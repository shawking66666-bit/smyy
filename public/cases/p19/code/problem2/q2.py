# -*- coding: utf-8 -*-
"""问题二：对每个目标问题，从问题列表中找出重复概率最大的前 10 个问题。

建模口径
  目标问题：附件1 全部 7294 个问题；对每个目标问题输出 top-10 编号与概率。
  两段式  ：先按 common.retrieve_candidates 的混合倒排索引检索生成
            CAND_K=40 的候选池（只遍历共享词，7294×7294 的稠密比对不可行），
            再用问题一训练的逻辑回归对候选逐对打概率重排，取概率最高的 10 个。
  评价    ：题面 R = N_detected/N_total，K=10。仅对附件2 中已知有重复的
            问题计分；已知重复对象可能不止一个，按该问题全部重复对象记账。
            主指标只统计「测试侧问题」（模型从未见过其任何标注），
            全体问题口径一并报告作参考。
  候选诊断：额外报告候选池 40 能罩住全部真实重复对象的问题占比
            （cand_recall40），它是词面检索召回的天花板，诚实入档。

运行：python q2.py all    （依赖 q1 训好的模型，产出 output/result2.csv、
      output/result2_有重复目标top10.csv，并在 results.json 追加 q2 节）
"""

import csv
import json
import sys
import time

import common
import q1
from case_config import prepare_outputs


# ------------------------------------------------------------
# 2.1 逐目标问题检索 + 重排
# ------------------------------------------------------------

def rank_one_question(qid, ctx, cand_k=common.CAND_K):
    """单个目标问题的 top-10：候选生成 -> 配对特征 -> 逻辑回归概率 -> 降序。"""
    candidates = common.retrieve_candidates(qid, ctx["vec_en"], ctx["vec_zh"],
                                   ctx["inv_en"], ctx["inv_zh"], top_k=cand_k,
                                   pos=ctx["id_pos"])
    scored = []
    for cand_id, _retrieval_score in candidates:
        feats = common.pair_features(ctx["vec_en"][qid], ctx["vec_en"][cand_id],
                                     ctx["vec_zh"][qid], ctx["vec_zh"][cand_id],
                                     ctx["toks"][qid], ctx["toks"][cand_id],
                                     ctx["cng"][qid], ctx["cng"][cand_id])
        scored.append((cand_id, ctx["model"].predict_proba_one(feats)))
    scored.sort(key=lambda kv: -kv[1])
    return scored[:common.TOP_K]


def run_retrieval(ctx):
    """全部问题过一遍检索重排，返回 qid -> [(cand_id, prob)×10] 与耗时。"""
    timer = common.Timer()
    all_ranks = {}
    for i, qid in enumerate(sorted(ctx["texts"]), 1):
        all_ranks[qid] = rank_one_question(qid, ctx)
        if i % 1000 == 0:
            timer.lap(f"已检索 {i} 问")
    return all_ranks, timer.lap("检索重排全量")["seconds"]


# ------------------------------------------------------------
# 2.2 Recall@10 记账
# ------------------------------------------------------------

def score_recall(all_ranks, dups_by_q, scope_ids):
    """对 scope 内、且已知有重复对象的目标问题记账 Recall@10。"""
    per_q = {}
    for qid in scope_ids:
        truth = dups_by_q.get(qid)
        if not truth:
            continue
        ranked = [cid for cid, _ in all_ranks.get(qid, [])]
        detected = sum(1 for cid in ranked[:common.TOP_K] if cid in truth)
        per_q[qid] = {"n_total": len(truth), "n_detected": detected,
                      "recall10": detected / len(truth)}
    values = [v["recall10"] for v in per_q.values()]
    mean = sum(values) / len(values) if values else 0.0
    return per_q, mean


def candidate_pool_recall(ctx, dups_by_q, scope_ids, cand_k=common.CAND_K):
    """诊断指标：真实重复对象全部落入候选池的问题占比（检索召回天花板）。"""
    hit = total = 0
    for qid in scope_ids:
        truth = dups_by_q.get(qid)
        if not truth:
            continue
        cands = common.retrieve_candidates(qid, ctx["vec_en"], ctx["vec_zh"],
                                   ctx["inv_en"], ctx["inv_zh"], top_k=cand_k)
        total += 1
        if truth <= {cid for cid, _ in cands}:
            hit += 1
    return hit / total if total else 0.0


# ------------------------------------------------------------
# 2.3 主流程：写 result2.csv 与 results.json 的 q2 节
# ------------------------------------------------------------

def main(ctx=None):
    prepare_outputs()
    ctx = ctx or q1.main()
    dups_by_q = common.known_dups_by_q(ctx["labels"])

    all_ranks, retrieval_seconds = run_retrieval(ctx)

    per_test, recall_test = score_recall(all_ranks, dups_by_q, ctx["test_q"])
    per_all, recall_all = score_recall(all_ranks, dups_by_q, ctx["texts"].keys())
    cand_recall = candidate_pool_recall(ctx, dups_by_q, ctx["test_q"])

    path = common.result_path("result2.csv")
    with open(path, "w", encoding="utf-8-sig", newline="") as f:
        writer = csv.writer(f)
        head = (["questionID", "n_total", "n_detected", "recall10"]
                + [f"top{k}_id" for k in range(1, common.TOP_K + 1)]
                + [f"top{k}_p" for k in range(1, common.TOP_K + 1)])
        writer.writerow(head)
        for qid in sorted(ctx["texts"]):
            ranked = all_ranks[qid]
            stat = per_all.get(qid)
            row = [qid,
                   stat["n_total"] if stat else 0,
                   stat["n_detected"] if stat else 0,
                   f"{stat['recall10']:.4f}" if stat else ""]
            row += [cid for cid, _ in ranked]
            row += [f"{p:.4f}" for _, p in ranked]
            writer.writerow(row)

    # 有已知重复对象的目标问题子表（评审最关心的一份明细）
    path_sub = common.result_path("result2_有重复目标top10.csv")
    with open(path_sub, "w", encoding="utf-8-sig", newline="") as f:
        writer = csv.writer(f)
        head = (["questionID", "split", "known_duplicates", "n_detected", "recall10"]
                + [f"top{k}_id" for k in range(1, common.TOP_K + 1)])
        writer.writerow(head)
        for qid in sorted(per_all):
            truth = sorted(dups_by_q[qid])
            side = "test" if qid in ctx["test_q"] else "train"
            row = [qid, side, " ".join(map(str, truth)),
                   per_all[qid]["n_detected"], f"{per_all[qid]['recall10']:.4f}"]
            row += [cid for cid, _ in all_ranks[qid]]
            writer.writerow(row)

    results = q1._load_results()
    results["q2"] = {
        "k": common.TOP_K,
        "candidates_k": common.CAND_K,
        "n_targets": len(all_ranks),
        "eval_questions": len(per_all),
        "eval_questions_test": len(per_test),
        "recall10_test": round(recall_test, 4),
        "recall10_all": round(recall_all, 4),
        "recall10_test_pct": round(recall_test * 100, 2),
        "recall10_all_pct": round(recall_all * 100, 2),
        "cand_recall40_test": round(cand_recall, 4),
        "cand_recall40_test_pct": round(cand_recall * 100, 2),
    }
    q1._save_results(results)
    ctx["results"] = results
    ctx["all_ranks"] = all_ranks
    ctx["per_all_recall"] = per_all

    print("== 问题二（top-10 相似问题检索）==")
    print(f"目标问题 {len(all_ranks)} 个，其中已知有重复 {len(per_all)} 个"
          f"（测试侧 {len(per_test)} 个）")
    print(f"Recall@10：测试侧 {recall_test:.4f}（主指标），全体 {recall_all:.4f}（参考）")
    print(f"候选池诊断：真实重复对象全进 top{common.CAND_K} 候选的测试问题占比 "
          f"{cand_recall:.4f} —— 这是词面检索的召回天花板")
    print(f"耗时 {retrieval_seconds}s -> result2.csv + result2_有重复目标top10.csv + results.json")
    return ctx


if __name__ == "__main__":
    if len(sys.argv) < 2 or sys.argv[1] not in ("all",):
        print("用法: python q2.py all")
        sys.exit(2)
    main()
