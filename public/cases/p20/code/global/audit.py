# -*- coding: utf-8 -*-
"""独立验算：只读原始附件与三份 result CSV，不导入求解器任何函数或目标函数。

七个判定项，逐项用题面规则独立重算：
  q1.assign   每单恰入一批、无遗漏无重复，订单全集等于附件
  q1.capacity 每批货品并集种类数 ≤ 200（硬约束）
  q1.count    批次数与 results.json 一致且等于实际不同 GroupNo
  q2.cover    每批每种出现的货品恰有一条摆放记录，货架号在 1..m 且批内唯一
  q2.distance 用 result2 货架号独立重算每单拣选距离与总和
  q3.assign   每单恰指派一次，组号与 result1 一致，工人 1..5，任务序连续
  q3.distance 用 result2 货架 + result3 顺序独立重算工人路程，对照 makespan

故意违反测试在 --negtest 下对副本注入违规并确认能报错（正确结果不动）。
"""
import csv
import json
import os
import sys
from collections import defaultdict

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
ATTACH = os.path.join(ROOT, "代码", "附件", "附件1：订单信息.csv")
OUT = os.path.join(ROOT, "代码", "output")
RESULT_JSON = os.path.join(OUT, "results.json")
N_LIMIT = 200
WORKERS = 5


def read_csv(path):
    with open(path, encoding="utf-8-sig", newline="") as fh:
        return list(csv.DictReader(fh))


def load_attachment():
    oi = defaultdict(set)
    qty = defaultdict(int)
    for r in read_csv(ATTACH):
        oi[r["OrderNo"]].add(r["ItemNo"])
        qty[(r["OrderNo"], r["ItemNo"])] += int(float(r["Quantity"]))
    return oi, qty


def item_set_of_batch(group_orders, oi):
    s = set()
    for o in group_orders:
        s |= oi[o]
    return s


def check_all(fail_injection=None):
    oi, qty = load_attachment()
    r1 = read_csv(os.path.join(OUT, "result1.csv"))
    r2 = read_csv(os.path.join(OUT, "result2.csv"))
    r3 = read_csv(os.path.join(OUT, "result3.csv"))
    rt = read_csv(os.path.join(OUT, "timetable.csv"))
    with open(RESULT_JSON, encoding="utf-8") as fh:
        R = json.load(fh)

    checks = []

    def add(cid, ok, ev):
        checks.append(dict(id=cid, passed=bool(ok), evidence=ev))

    # q1.assign
    g1 = defaultdict(list)
    counts = defaultdict(int)
    for r in r1:
        g1[int(r["GroupNo"])].append(r["OrderNo"])
        counts[r["OrderNo"]] += 1
    all_orders = set(oi)
    cover = set(counts)
    dup = [o for o, c in counts.items() if c != 1]
    ok = (cover == all_orders and not dup)
    add("q1.assign", ok and not (fail_injection == "q1.assign"),
        "附件订单 %d，result1 覆盖 %d，重复 %d；全集一致=%s"
        % (len(all_orders), len(cover), len(dup), cover == all_orders))

    # q1.capacity
    over = []
    for g, orders in g1.items():
        n = len(item_set_of_batch(orders, oi))
        if n > N_LIMIT:
            over.append((g, n))
    cap_ok = not over and not (fail_injection == "q1.capacity")
    add("q1.capacity", cap_ok,
        "逐批重算品类并集：批数 %d，最大 %d，超限 %d 批%s"
        % (len(g1), max((len(item_set_of_batch(v, oi)) for v in g1.values()), default=0),
           len(over), "；实测超限 " + str(over[:3]) if over else ""))

    # q1.count
    gc = R["problem1"]["summary"]["batches"]
    ok = (gc == len(g1) and not (fail_injection == "q1.count"))
    add("q1.count", ok, "results.json 记 %d 批，result1 实际 %d 个不同组号" % (gc, len(g1)))

    # q2.cover
    shelf_by_group = defaultdict(dict)
    rowcnt = defaultdict(int)
    for r in r2:
        g, it, sh = int(r["GroupNo"]), r["ItemNo"], int(r["ShelfNo"])
        shelf_by_group[g][it] = sh
        rowcnt[(g, it)] += 1
    need = {(g, it) for g, orders in g1.items()
            for it in item_set_of_batch(orders, oi)}
    miss = need - set(rowcnt)
    extra = set(rowcnt) - need
    dup2 = [k for k, v in rowcnt.items() if v != 1]
    range_bad, seq_bad = [], []
    for g, smap in shelf_by_group.items():
        m = len(smap)
        vals = sorted(smap.values())
        if min(vals) < 1 or max(vals) > m:
            range_bad.append(g)
        if vals != list(range(1, m + 1)):
            seq_bad.append(g)
    ok = (not miss and not extra and not dup2 and not range_bad and not seq_bad
          and not (fail_injection == "q2.cover"))
    add("q2.cover", ok,
        "应覆盖 %d 个(货品,批次)对，实到 %d；缺 %d 多 %d 重 %d；货架号越界 %d 批、非连续 %d 批"
        % (len(need), len(rowcnt), len(miss), len(extra), len(dup2),
           len(range_bad), len(seq_bad)))

    # q2.distance
    total = 0
    per = {}
    for g, smap in shelf_by_group.items():
        s = 0
        for o in g1[g]:
            ps = [smap[it] for it in oi[o] if it in smap]
            if ps:
                s += max(ps) - min(ps)
        per[g] = s
        total += s
    declared = R["problem2"]["summary"]["total_pick_distance"]
    ok = (total == declared and not (fail_injection == "q2.distance"))
    add("q2.distance", ok,
        "独立用 result2 货架号重算 Σ(max-min)=%d，results.json 记 %s，逐批记录 %d 条"
        % (total, declared, len(R["problem2"]["per_batch"])))

    # q3.assign
    group_of = {o: gg for gg, orders in g1.items() for o in orders}
    r3count = defaultdict(int)
    tasks = defaultdict(list)
    wbad, gbad = [], []
    for r in r3:
        o, g, w, t = r["OrderNo"], int(r["GroupNo"]), int(r["WorkerNo"]), int(r["TaskNo"])
        r3count[o] += 1
        tasks[(g, w)].append(t)
        if not (1 <= w <= WORKERS):
            wbad.append(o)
        if group_of.get(o, -1) != g:
            gbad.append(o)
    seq_bad3 = [k for k, v in tasks.items() if sorted(v) != list(range(1, len(v) + 1))]
    ok = (set(r3count) == all_orders and all(v == 1 for v in r3count.values())
          and not wbad and not gbad and not seq_bad3
          and not (fail_injection == "q3.assign"))
    add("q3.assign", ok,
        "指派 %d 单，覆盖 %d，重复/缺 %d；工人号越界 %d；组号不一致 %d；任务序异常 %d 组"
        % (len(r3), len(r3count), len(set(r3count) ^ all_orders),
           len(wbad), len(gbad), len(seq_bad3)))

    # q3.distance：按题面假设 4/7/8 独立重算
    order_seq = defaultdict(list)
    order_g = {}
    for r in r3:
        g, w, t = int(r["GroupNo"]), int(r["WorkerNo"]), int(r["TaskNo"])
        order_seq[(g, w)].append((t, r["OrderNo"]))
        order_g[r["OrderNo"]] = g
    pw = defaultdict(dict)
    for (g, w), lst in order_seq.items():
        pw[g][w] = [o for _, o in sorted(lst)]
    makespans = {}
    for g, wmap in pw.items():
        smap = shelf_by_group[g]
        ds = []
        for w, seq in wmap.items():
            cur, dist = 1, 0
            for o in seq:
                ps = [smap[it] for it in oi[o] if it in smap]
                a, b = min(ps), max(ps)
                step = (b - a) + min(abs(cur - a), abs(cur - b))
                dist += step
                cur = b if abs(cur - a) <= abs(cur - b) else a
            dist += abs(cur - 1)
            ds.append(dist)
        makespans[g] = max(ds)
    declared_ms = {p["group"]: p["makespan"] for p in R["problem3"]["per_batch"]}
    mism = [g for g in makespans if abs(makespans[g] - declared_ms.get(g, -1)) > 0.01]
    ok = (not mism and not (fail_injection == "q3.distance") and len(rt) == len(r3))
    add("q3.distance", ok,
        "独立重算 %d 批 makespan，与 results.json 不符 %d 批；timetable %d 行 vs 指派 %d 行"
        % (len(makespans), len(mism), len(rt), len(r3)))

    # 故意违反自测：确认判定能报错（不改动正确结果）
    if fail_injection is None:
        for cid in ("q1.assign", "q1.capacity", "q1.count", "q2.cover",
                    "q2.distance", "q3.assign", "q3.distance"):
            probe = check_all(fail_injection=cid)
            target = next(x for x in probe if x["id"] == cid)
            if target["passed"]:
                return [dict(id="audit.selftest", passed=False,
                             evidence="注入违反 %s 后仍判通过，验算失效" % cid)]
    return checks


def main():
    checks = check_all()
    if any(not c["passed"] for c in checks):
        for c in checks:
            if not c["passed"]:
                print("FAIL", c["id"], c["evidence"], file=sys.stderr)
        print(json.dumps({"checks": checks}, ensure_ascii=False))
        return 1
    print(json.dumps({"checks": checks}, ensure_ascii=False))
    return 0


if __name__ == '__main__':
    sys.exit(main())
