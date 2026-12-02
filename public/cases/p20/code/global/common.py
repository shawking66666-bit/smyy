# -*- coding: utf-8 -*-
"""公共层：题面参数 / 附件读取 / 分批引擎 / 摆放算子 / 距离核算 / 输出。

三问共用这一层。q1 定批次，q2 在每个批次内定货品货架序号，q3 在已知摆放的
前提下把订单指派给 5 名分拣工并排定各自任务顺序。全项目只此一份参数与核算，
避免三问口径分叉。

题面参数（第十四届华中杯 A 题，题面 PDF 第 2-3 页）
  货架数 N = 200；分拣工人数 n = 5；订单 D0001..D0923；货品 P0001..P1941。
  假设 8：相邻货架距离为单位 1，时间与运动距离成正比，速度相同取 1。
  假设 4：经过某货品所在货架至少一次即视为拣到（区间 [min,max] 一次走完即可）。

分节
  1. 参数与路径
  2. 数据层  读附件、建订单->货品位集、一致性体检
  3. 分批引擎  多头贪心 + 局部回填（Q1 用，Q2/Q3 复用结果）
  4. 摆放算子  共现图 + BFS 序 + 2-opt（Q2 用）
  5. 距离核算  订单拣选距离、工人路径距离、均衡指标（Q3 用）
  6. 输出层  result1/2/3.csv、timetable.csv、results.json
"""
import csv
import json
import os
import random
import time
from collections import defaultdict, deque

import case_config as cfg

DATA_DIR = cfg.DATA_DIR
RESULT_DIR = cfg.RESULT_DIR
ATTACH1 = cfg.attachment_path("附件1：订单信息.csv", "订单信息.csv")

# ------------------------------------------------------------
# 1. 题面参数（改参数只改这一段）
# ------------------------------------------------------------
SHELF_N = 200          # 货架数量 N
WORKERS = 5            # 分拣工人数 n
N_ORDERS_DOC = 923     # 题面声明订单数
N_ITEMS_DOC = 1941     # 题面声明货品种类数
SEED = 20261114        # 固定随机种子，保证干净复跑逐字节一致
GRASP_STARTS = 24      # 分批多头起点数
MAX_BATCH_W = 200      # 每批货品种类上限 = 货架数 N


# ------------------------------------------------------------
# 2. 数据层
# ------------------------------------------------------------
def load_problem():
    """读附件 1 → 问题实例。位集用 int 的第 k 位表示货品 P(k+1)。"""
    if hasattr(cfg, "prepare_outputs"):
        cfg.prepare_outputs()
    order_items = defaultdict(set)
    quantity = defaultdict(int)
    n_rows = 0
    with open(ATTACH1, encoding="utf-8-sig", newline="") as fh:
        for row in csv.DictReader(fh):
            o = row["OrderNo"].strip()
            it = row["ItemNo"].strip()
            q = int(float(row["Quantity"]))
            order_items[o].add(it)
            quantity[(o, it)] += q
            n_rows += 1
    orders = {}
    for o in sorted(order_items):
        bits = 0
        items = []
        for it in sorted(order_items[o]):
            k = int(it[1:]) - 1
            bits |= (1 << k)
            items.append(it)
        orders[o] = dict(bits=bits, items=items, size=len(items))
    item_ids = sorted({it for v in orders.values() for it in v["items"]})
    return dict(orders=orders, item_ids=item_ids, quantity=quantity, n_rows=n_rows,
                n_orders=len(orders), n_items=len(item_ids))


def item_index(item_ids):
    return {name: i for i, name in enumerate(item_ids)}


def describe(P, log=print):
    sizes = [o["size"] for o in P["orders"].values()]
    incidences = sum(sizes)
    log("  订单 %d · 货品种类 %d · 明细行 %d · 货品实例 %d"
        % (P["n_orders"], P["n_items"], P["n_rows"], incidences))
    log("  单订单货品种类 min/max/mean = %d/%d/%.2f（上限 %d）"
        % (min(sizes), max(sizes), sum(sizes) / len(sizes), MAX_BATCH_W))
    log("  容量体积上界 ceil(实例数/200) = %d（仅作参考，非严谨下界）"
        % (-(-incidences // MAX_BATCH_W)))
    return dict(incidences=incidences, min_size=min(sizes), max_size=max(sizes),
                mean_size=sum(sizes) / len(sizes))


def lower_bound_clique(P, restarts=12):
    """冲突图贪心团：任意两单若并集货品数 > 200，则不能同批。

    团内订单必须两两不同批，因此团大小是批次数的严谨下界。
    多种起点贪心取最大团；起点按货品种类降序并加随机扰动。
    """
    names = sorted(P["orders"], key=lambda o: (-P["orders"][o]["size"], o))
    bits = {o: P["orders"][o]["bits"] for o in names}
    best = []
    for s in range(restarts):
        rnd = random.Random(SEED + 9000 + s)
        order = list(names)
        if s:
            for i in range(len(order)):
                j = min(len(order) - 1, i + rnd.randint(1, 20))
                order[i], order[j] = order[j], order[i]
        clique = []
        for o in order:
            if all((bits[o] | bits[c]).bit_count() > MAX_BATCH_W for c in clique):
                clique.append(o)
        if len(clique) > len(best):
            best = clique
    return len(best), sorted(best)


# ------------------------------------------------------------
# 3. 分批引擎（Q1）
# ------------------------------------------------------------
def greedy_batches(P, order_seq, rnd):
    """按给定订单序列做 best-fit：放入使并集增量最小的可行批次。

    best-fit 只比较 (batch|order).bit_count()，是纯整数位运算，200 上限硬约束。
    返回 batch list，元素为 dict(mask, orders=list)。
    """
    batches = []
    for name in order_seq:
        bits = P["orders"][name]["bits"]
        best_i, best_cost = -1, None
        for i, b in enumerate(batches):
            cost = (b["mask"] | bits).bit_count()
            if cost <= MAX_BATCH_W and (best_cost is None or cost < best_cost):
                best_i, best_cost = i, cost
        if best_i < 0:
            batches.append(dict(mask=bits, orders=[name]))
        else:
            batches[best_i]["mask"] |= bits
            batches[best_i]["orders"].append(name)
    return batches


def local_refine(P, batches, rnd, rounds=6):
    """局部回填：反复尝试把某单挪进别的批，看能否整批清空，减少批次数。

    只接受严格减少批次数或同等批次数下降低总"货品槽占用"的移动，避免震荡。
    """
    batches = [dict(mask=b["mask"], orders=list(b["orders"])) for b in batches]
    other_masks = [0] * len(batches)
    for i, b in enumerate(batches):
        for o in b["orders"]:
            other_masks[i] |= P["orders"][o]["bits"]
    for _ in range(rounds):
        changed = False
        # 按订单数从少到多尝试清空小批
        order_idx = sorted(range(len(batches)), key=lambda i: len(batches[i]["orders"]))
        for i in order_idx:
            if i >= len(batches) or not batches[i]["orders"]:
                continue
            if len(batches[i]["orders"]) > 12:
                continue
            moved_all = True
            for name in list(batches[i]["orders"]):
                bits = P["orders"][name]["bits"]
                rest = 0
                for o in batches[i]["orders"]:
                    if o != name:
                        rest |= P["orders"][o]["bits"]
                placed = False
                cand = list(range(len(batches)))
                rnd.shuffle(cand)
                for j in cand:
                    if j == i or batches[j] is None or not batches[j]["orders"]:
                        continue
                    if ((batches[j]["mask"] | bits).bit_count() <= MAX_BATCH_W):
                        batches[j]["mask"] |= bits
                        batches[j]["orders"].append(name)
                        placed = True
                        break
                if placed:
                    batches[i]["mask"] = rest
                    batches[i]["orders"].remove(name)
                else:
                    moved_all = False
            if moved_all and not batches[i]["orders"]:
                batches[i] = None
                changed = True
        batches = [b for b in batches if b is not None]
        if not changed:
            break
    return batches


def batch_sizes(batches):
    return sorted(len(b["orders"]) for b in batches)


def build_batches(P, log=print):
    """多起点 GRASP：随机化订单顺序做 best-fit + 局部回填，取批次数最少者。"""
    base = sorted(P["orders"], key=lambda o: (-P["orders"][o]["size"], o))
    best = None
    history = []
    for s in range(GRASP_STARTS):
        rnd = random.Random(SEED + s)
        if s == 0:
            seq = base
        else:
            seq = list(base)
            # 先按规模分档，再在档内扰动，保持大体 FFD 性质
            for i in range(len(seq)):
                j = min(len(seq) - 1, i + rnd.randint(1, 6))
                seq[i], seq[j] = seq[j], seq[i]
        b = greedy_batches(P, seq, rnd)
        n0 = len(b)
        b = local_refine(P, b, rnd)
        n1 = len(b)
        history.append(dict(start=s, raw=n0, refined=n1))
        if best is None or n1 < len(best):
            best = b
    best = sorted(best, key=lambda b: -len(b["orders"]))
    for gi, b in enumerate(best, 1):
        b["gid"] = gi
        b["orders"].sort()
    log("  分批：%d 批（原始最好 %d，回填后 %d），单批订单数 %d..%d"
        % (len(best), min(h["raw"] for h in history), len(best),
           min(len(b["orders"]) for b in best), max(len(b["orders"]) for b in best)))
    return best, history


def batch_item_list(P, batch):
    mask = 0
    for o in batch["orders"]:
        mask |= P["orders"][o]["bits"]
    idx = item_index(P["item_ids"])
    return [P["item_ids"][k] for k in range(len(P["item_ids"])) if mask & (1 << k)]


# ------------------------------------------------------------
# 4. 摆放算子（Q2）
# ------------------------------------------------------------
def cooccurrence(P, batch, items):
    """构建货品共现权重：同一订单里同时出现的货品对 +1。"""
    pos = item_index(items)
    w = defaultdict(int)
    for name in batch["orders"]:
        lst = [pos[x] for x in P["orders"][name]["items"] if x in pos]
        for a in range(len(lst)):
            for b in range(a + 1, len(lst)):
                u, v = sorted((lst[a], lst[b]))
                w[(u, v)] += 1
    return w


def bfs_order(m, w):
    """从度数最高点做 BFS 式扩展，得到一组紧凑排列（seriation 初值）。"""
    deg = [0] * m
    for (u, v), c in w.items():
        deg[u] += c
        deg[v] += c
    start = max(range(m), key=lambda i: (deg[i], -i))
    adj = [[] for _ in range(m)]
    for (u, v), c in w.items():
        adj[u].append((v, c))
        adj[v].append((u, c))
    for a in adj:
        a.sort(key=lambda t: (-t[1], t[0]))
    order, seen, q = [], set(), deque([start])
    seen.add(start)
    while q:
        u = q.popleft()
        order.append(u)
        for v, _ in adj[u]:
            if v not in seen:
                seen.add(v)
                q.append(v)
    for i in range(m):
        if i not in seen:
            order.append(i)
    return order


def total_pick_distance(order_positions):
    """给定每单货品的货架序号列表，求拣选距离总和。"""
    return sum(max(ps) - min(ps) for ps in order_positions if ps)


def perm_pick_distance(order_positions, perm):
    """perm 是「按货架从左到右的货品原始下标序列」；订单位置列表记的是原始下标。

    评价时先把原始下标映射为货架位次（逆排列），再求 Σ(max-min)。
    """
    inv = [0] * len(perm)
    for rank, idx in enumerate(perm):
        inv[idx] = rank
    return total_pick_distance([[inv[p] for p in ps] for ps in order_positions])


def two_opt_perm(order_positions, perm, rounds=3):
    """对货架排列做 2-opt：反转片段，若降低拣选距离总和则接受。"""
    cur = list(perm)
    best = perm_pick_distance(order_positions, cur)
    for _ in range(rounds):
        improved = False
        for i in range(len(cur)):
            for j in range(i + 1, len(cur)):
                new = cur[:i] + cur[i:j + 1][::-1] + cur[j + 1:]
                val = perm_pick_distance(order_positions, new)
                if val < best:
                    cur, best, improved = new, val, True
        if not improved:
            break
    return cur, best


def arrange_batch(P, batch, items):
    """在一个批次内安排货品到货架 1..m，使拣选距离总和尽量小。"""
    m = len(items)
    if m <= 1:
        return {items[i]: i + 1 for i in range(m)}, 0
    w = cooccurrence(P, batch, items)
    perm = bfs_order(m, w)
    pos_map = {name: i for i, name in enumerate(items)}
    ops = [[pos_map[x] for x in P["orders"][o]["items"] if x in pos_map]
           for o in batch["orders"]]
    ops = [ps for ps in ops if ps]
    perm, dist = two_opt_perm(ops, perm)
    inv = [0] * m
    for rank, idx in enumerate(perm):
        inv[idx] = rank
    shelf = {items[idx]: inv[idx] + 1 for idx in range(m)}
    return shelf, dist


def pick_distance_lb(P, batches):
    """严谨下界：单订单含 s 种货品，其拣选距离至少 s-1。全批次求和。"""
    return sum(P["orders"][o]["size"] - 1 for b in batches for o in b["orders"])


# ------------------------------------------------------------
# 5. 距离核算（Q3）
# ------------------------------------------------------------
def order_interval(P, name, shelf):
    ps = [shelf[it] for it in P["orders"][name]["items"] if it in shelf]
    return (min(ps), max(ps)) if ps else (1, 1)


def worker_distance(seq, intervals):
    """一名分拣工从 1 号货架出发，依次完成 seq 中订单后返回 1 号货架的距离。

    当前位置 cur，订单区间 [a,b]：走过 a..b 一次即可拣到全部。
    新末点取离 cur 更近的一端：cost += (b-a) + min(|cur-a|,|cur-b|)。
    """
    cur, dist, legs = 1, 0, []
    for o in seq:
        a, b = intervals[o]
        to_a, to_b = abs(cur - a), abs(cur - b)
        if to_a <= to_b:
            step = (b - a) + to_a
            cur = b
        else:
            step = (b - a) + to_b
            cur = a
        dist += step
        legs.append(dict(order=o, a=a, b=b, step=step, end=cur))
    dist += abs(cur - 1)
    return dist, legs


def schedule_batch(P, batch, shelf, workers=WORKERS, rnd=None):
    """LPT 式指派 + 邻域改进：先按区间跨度降序插入当前路程最短的工人，
    再做 relocate/swap 邻域，目标 = 最大距离(完工) + 0.6*(极差)。"""
    rnd = rnd or random.Random(SEED)
    intervals = {o: order_interval(P, o, shelf) for o in batch["orders"]}
    seqs = [[] for _ in range(workers)]

    def evaluates():
        ds = [worker_distance(s, intervals)[0] for s in seqs]
        return ds, max(ds) - min(ds)

    def objective():
        ds, spread = evaluates()
        return max(ds) + 0.6 * spread

    names = sorted(batch["orders"],
                   key=lambda o: (-(intervals[o][1] - intervals[o][0]), -intervals[o][1], o))
    for name in names:
        best_w, best_delta = 0, None
        for w in range(workers):
            seqs[w].append(name)
            d, _ = worker_distance(seqs[w], intervals)
            delta = d + (0 if len(seqs[w]) == 1 else 0)
            seqs[w].pop()
            if best_delta is None or delta < best_delta:
                best_w, best_delta = w, delta
        seqs[best_w].append(name)

    cur = objective()
    for _ in range(60):
        improved = False
        # relocate
        for src in range(workers):
            if not seqs[src]:
                continue
            for idx in range(len(seqs[src])):
                name = seqs[src][idx]
                for dst in range(workers):
                    if dst == src:
                        continue
                    moved = seqs[src][:idx] + seqs[src][idx + 1:]
                    seqs[src] = moved
                    seqs[dst].append(name)
                    val = objective()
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
        # swap
        for a in range(workers):
            for b in range(a + 1, workers):
                if not seqs[a] or not seqs[b]:
                    continue
                ia, ib = rnd.randrange(len(seqs[a])), rnd.randrange(len(seqs[b]))
                seqs[a][ia], seqs[b][ib] = seqs[b][ib], seqs[a][ia]
                val = objective()
                if val < cur - 1e-9:
                    cur, improved = val, True
                    break
                seqs[a][ia], seqs[b][ib] = seqs[b][ib], seqs[a][ia]
            if improved:
                break
        if not improved:
            break
    ds, spread = evaluates()
    detail = []
    for w in range(workers):
        d, legs = worker_distance(seqs[w], intervals)
        detail.append(dict(worker=w + 1, seq=list(seqs[w]), distance=d, legs=legs))
    return dict(detail=detail, distances=ds, makespan=max(ds), spread=spread,
                intervals=intervals)


def balance_stats(distances):
    m = sum(distances) / len(distances)
    var = sum((x - m) ** 2 for x in distances) / len(distances)
    return dict(mean=m, spread=max(distances) - min(distances),
                cv=(var ** 0.5 / m) if m else 0.0)


# ------------------------------------------------------------
# 6. 输出层
# ------------------------------------------------------------
def write_csv(name, fieldnames, rows):
    path = os.path.join(RESULT_DIR, name)
    with open(path, "w", encoding="utf-8-sig", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=fieldnames)
        w.writeheader()
        w.writerows(rows)
    return path


def write_json(name, data):
    path = os.path.join(RESULT_DIR, name)
    with open(path, "w", encoding="utf-8") as fh:
        json.dump(data, fh, ensure_ascii=False, indent=1)
    return path


def fmt_float(x, n=2):
    return round(float(x), n)
