# -*- coding: utf-8 -*-
"""补充实验：问题三的对照基线与权衡系数敏感性（只读冻结结果，不改主解）。

用法：python sensitivity.py

实验 A  顺序轮转基线：每批订单按编号轮转分给 5 人，任务顺序按编号升序。
实验 B  标量化系数 lambda 取 0 / 0.3 / 0.6 / 1.2，重跑同一 LPT+邻域搜索，
        观察完工路程 max D 与均衡极差 max D-min D 的变化。
几何口径直接调用公共层的直线区间覆盖距离，不导入 q3 的求解结果作为目标。
"""
import csv
import json
import os
import random
from collections import defaultdict

import case_config as cfg
import common as C

OUT = cfg.RESULT_DIR
LAMBDAS = [0.0, 0.3, 0.6, 1.2]


def read_csv(name):
    with open(os.path.join(OUT, name), encoding="utf-8-sig", newline="") as fh:
        return list(csv.DictReader(fh))


def load_frozen():
    P = C.load_problem()
    batches = defaultdict(list)
    for r in read_csv("result1.csv"):
        batches[int(r["GroupNo"])].append(r["OrderNo"])
    shelf = defaultdict(dict)
    for r in read_csv("result2.csv"):
        shelf[int(r["GroupNo"])][r["ItemNo"]] = int(r["ShelfNo"])
    return P, batches, shelf


def intervals_for(P, gid, orders, shelf):
    return {o: C.order_interval(P, o, shelf[gid]) for o in orders}


def schedule_lambda(orders, intervals, lam, seed):
    """与 q3 相同结构的 LPT+relocate/swap，标量化系数改为参数 lam。"""
    rnd = random.Random(seed)
    seqs = [[] for _ in range(C.WORKERS)]

    def objective():
        ds = [C.worker_distance(s, intervals)[0] for s in seqs]
        return max(ds) + lam * (max(ds) - min(ds)), ds

    names = sorted(orders, key=lambda o: (-(intervals[o][1] - intervals[o][0]),
                                          -intervals[o][1], o))
    for name in names:
        best_w, best_d = 0, None
        for w in range(C.WORKERS):
            seqs[w].append(name)
            d = C.worker_distance(seqs[w], intervals)[0]
            seqs[w].pop()
            if best_d is None or d < best_d:
                best_w, best_d = w, d
        seqs[best_w].append(name)

    cur, _ = objective()
    for _ in range(60):
        improved = False
        for src in range(C.WORKERS):
            if not seqs[src]:
                continue
            for idx in range(len(seqs[src])):
                name = seqs[src][idx]
                for dst in range(C.WORKERS):
                    if dst == src:
                        continue
                    moved = seqs[src][:idx] + seqs[src][idx + 1:]
                    seqs[src], seqs[dst] = moved, seqs[dst] + [name]
                    val, _ = objective()
                    if val < cur - 1e-9:
                        cur, improved = val, True
                        break
                    seqs[dst].pop()
                    seqs[src] = moved[:idx] + [name] + moved[idx:]
                if improved:
                    break
            if improved:
                break
        if improved:
            continue
        for a in range(C.WORKERS):
            for b in range(a + 1, C.WORKERS):
                if not seqs[a] or not seqs[b]:
                    continue
                ia, ib = rnd.randrange(len(seqs[a])), rnd.randrange(len(seqs[b]))
                seqs[a][ia], seqs[b][ib] = seqs[b][ib], seqs[a][ia]
                val, _ = objective()
                if val < cur - 1e-9:
                    cur, improved = val, True
                    break
                seqs[a][ia], seqs[b][ib] = seqs[b][ib], seqs[a][ia]
            if improved:
                break
        if not improved:
            break
    return objective()[1]


def main():
    P, batches, shelf = load_frozen()
    baseline_spans, baseline_spreads = [], []
    opt_spans, opt_spreads = [], []
    lambda_rows = {str(x): {"span": 0.0, "spread": 0.0} for x in LAMBDAS}

    frozen3 = defaultdict(lambda: defaultdict(list))
    for r in read_csv("result3.csv"):
        frozen3[int(r["GroupNo"])][int(r["WorkerNo"])].append(
            (int(r["TaskNo"]), r["OrderNo"]))

    for gid in sorted(batches):
        orders = sorted(batches[gid])
        iv = intervals_for(P, gid, orders, shelf)

        # A 顺序轮转
        rr = [[] for _ in range(C.WORKERS)]
        for k, o in enumerate(orders):
            rr[k % C.WORKERS].append(o)
        d_rr = [C.worker_distance(s, iv)[0] for s in rr]
        baseline_spans.append(max(d_rr))
        baseline_spreads.append(max(d_rr) - min(d_rr))

        # 冻结解的工人完工路程
        d_opt = []
        for w in range(1, C.WORKERS + 1):
            seq = [o for _, o in sorted(frozen3[gid][w])]
            d_opt.append(C.worker_distance(seq, iv)[0])
        opt_spans.append(max(d_opt))
        opt_spreads.append(max(d_opt) - min(d_opt))

        # B 系数敏感性
        for lam in LAMBDAS:
            ds = schedule_lambda(orders, iv, lam, C.SEED + gid)
            lambda_rows[str(lam)]["span"] += max(ds)
            lambda_rows[str(lam)]["spread"] += max(ds) - min(ds)

    summary = dict(
        n_batches=len(batches),
        baseline=dict(total_span=round(sum(baseline_spans), 2),
                      mean_spread=round(sum(baseline_spreads) / len(baseline_spans), 2)),
        optimized=dict(total_span=round(sum(opt_spans), 2),
                       mean_spread=round(sum(opt_spreads) / len(opt_spreads), 2)),
        lambda_sensitivity={k: dict(total_span=round(v["span"], 2),
                                    mean_spread=round(v["spread"] / len(batches), 2))
                            for k, v in lambda_rows.items()},
        note=("基线按订单编号轮转，不使用货品区间信息；lambda 实验复用区间覆盖几何，"
              "仅改变完工时间与均衡的权重，其余参数与随机种子相同。"),
    )
    path = os.path.join(OUT, "sensitivity.json")
    with open(path, "w", encoding="utf-8") as fh:
        json.dump(summary, fh, ensure_ascii=False, indent=2)
    print(json.dumps(summary, ensure_ascii=False, indent=2))
    print("已写出", path)


if __name__ == "__main__":
    main()
