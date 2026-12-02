# -*- coding: utf-8 -*-
"""问题一：判断两个问题是否重复的分类模型，输出重复概率，评价宏 F1。

建模口径
  正样本对：附件2 中 label=1 的行展开出的（重复问题 -> 原问题）对，
            无向去重后共 1004 对。
  负样本对：题面未给出成对负样本，按「问题级切分 + 同侧随机配对」构造，
            每个正样本配 2 个负样本，避开全部已知重复对。
  切分    ：按问题编号 80/20 切，同一问题的一切标注对只进一侧，
            训练时从未见过测试问题的任何标注（防泄漏）。
  特征    ：5 维（见 common.FEATURE_NAMES），逻辑回归输出重复概率。
  评价    ：题面 F1 = (1/n)·Σ 2P_i R_i/(P_i+R_i)，i 遍历 0/1 两类（宏平均），
            在测试对上报告；同时给多数类基线与词面余弦阈值基线做对照。
  灵敏度  ：英文字符 n-gram 长度 n∈{2,3,4} 各完整重训一次，不线性外推。

运行：python q1.py all    （产出 output/result1.csv 与 output/results.json 的 q1 节）
"""

import csv
import json
import sys
import time

import common
from case_config import prepare_outputs


# ------------------------------------------------------------
# 1.1 数据与特征准备（q2 复用）
# ------------------------------------------------------------

def prepare(char_n=common.CHAR_N):
    """读附件 -> 提特征 -> 建检索索引 -> 切分 -> 构造样本对 -> 训练逻辑回归。

    返回 ctx 字典，q2.py 直接 import q1 后调用本函数复用同一份模型与索引。
    """
    timer = common.Timer()
    prepare_outputs()
    texts_raw = common.load_questions()
    labels = common.load_labels()
    pairs_pos = common.known_pairs(labels)

    toks, cng, zmx = common.build_corpus_features(texts_raw, char_n)
    vec_en, inv_en, _ = common.tfidf_vectors(toks, common.RETRIEVE_CAP_EN)
    vec_zh, inv_zh, _ = common.tfidf_vectors(zmx, common.RETRIEVE_CAP_ZH)
    timer.lap("特征与索引")

    train_q, test_q = common.split_questions(texts_raw.keys())
    feats = {"tok": toks, "cng": cng, "zmx": zmx}
    rows = common.build_pair_dataset(pairs_pos, sorted(texts_raw), train_q, test_q,
                                     feats, vec_en, vec_zh, char_n)
    timer.lap("样本构造")

    x_train = [r["features"] for r in rows if r["split"] == "train"]
    y_train = [r["label"] for r in rows if r["split"] == "train"]
    model = common.LogisticRegression().fit(x_train, y_train)
    timer.lap("逻辑回归训练")

    # 倒排链换整数下标，检索时用数组累加（见 common.retrieve_candidates 注释）
    ids = sorted(texts_raw)
    pos, inv_en_idx = common.index_inverted(inv_en, ids)
    _, inv_zh_idx = common.index_inverted(inv_zh, ids)

    return {
        "timer": timer, "texts": texts_raw, "labels": labels,
        "pairs_pos": pairs_pos, "toks": toks, "cng": cng, "zmx": zmx,
        "vec_en": vec_en, "inv_en": inv_en_idx, "vec_zh": vec_zh, "inv_zh": inv_zh_idx,
        "id_pos": pos, "train_q": train_q, "test_q": test_q, "rows": rows, "model": model,
    }


# ------------------------------------------------------------
# 1.2 评价：宏 F1、两类查准/查全、基线对照
# ------------------------------------------------------------

def best_threshold(probs_labels, grid_points=60):
    """在训练对上按分位数扫描概率阈值，取宏 F1 最大者为工作点。

    为什么不固定 0.5：词面特征把「改写幅度大的重复对」和多数负样本压在同一侧，
    sigmoid 概率整体偏低，0.5 不是宏 F1 最优工作点；阈值属于模型标定的一部分，
    只允许用训练侧信息选定，测试对只做一次评价。
    """
    values = sorted(v for v, _ in probs_labels)
    grid = [values[int(len(values) * q / grid_points)] for q in range(1, grid_points)]
    labels = [lab for _, lab in probs_labels]
    best_t, best_f1 = 0.5, -1.0
    for t in grid:
        f1 = common.macro_f1(labels, [1 if v >= t else 0 for v, _ in probs_labels])
        if f1 > best_f1:
            best_t, best_f1 = t, f1
    # 阈值同样取 6 位小数后全程使用，保证交付明细、指标与验算三者逐位一致
    return round(best_t, 6)


def evaluate_split(rows, model, split, threshold):
    """对某一侧样本逐对打概率、按标定阈值判类，返回逐对明细与指标。"""
    subset = [r for r in rows if r["split"] == split]
    detail = []
    for r in subset:
        # 概率统一取 6 位小数：CSV 里的数、判类用的数、验算复算的数是同一个数
        prob = round(model.predict_proba_one(r["features"]), 6)
        detail.append({**r, "probability": prob,
                       "predicted": 1 if prob >= threshold else 0})
    y_true = [d["label"] for d in detail]
    y_pred = [d["predicted"] for d in detail]
    p0, r0, f10 = common.prf_counts(y_true, y_pred, 0)
    p1, r1, f11 = common.prf_counts(y_true, y_pred, 1)
    metrics = {
        "p_class0": round(p0, 4), "r_class0": round(r0, 4), "f1_class0": round(f10, 4),
        "p_class1": round(p1, 4), "r_class1": round(r1, 4), "f1_class1": round(f11, 4),
        "macro_f1": round(common.macro_f1(y_true, y_pred), 4),
        "accuracy": round(sum(1 for t, p in zip(y_true, y_pred) if t == p) / len(y_true), 4),
        "threshold": threshold,
        "n_pairs": len(detail),
    }
    return detail, metrics


def cosine_threshold_baseline(ctx):
    """对照基线：只看词元 TF-IDF 余弦一个特征，
    阈值在训练对上扫描取宏 F1 最大者，再到测试对上评价。"""
    train = [(r["features"][0], r["label"]) for r in ctx["rows"] if r["split"] == "train"]
    values = sorted(v for v, _ in train)
    grid = [values[int(len(values) * q / 40)] for q in range(1, 40)]
    best_t, best_f1 = 0.5, -1.0
    for t in grid:
        y_pred = [1 if v >= t else 0 for v, _ in train]
        f1 = common.macro_f1([lab for _, lab in train], y_pred)
        if f1 > best_f1:
            best_t, best_f1 = t, f1
    test = [(r["features"][0], r["label"]) for r in ctx["rows"] if r["split"] == "test"]
    y_true = [lab for _, lab in test]
    y_pred = [1 if v >= best_t else 0 for v, _ in test]
    return {"threshold": round(best_t, 6),
            "train_macro_f1": round(best_f1, 4),
            "test_macro_f1": round(common.macro_f1(y_true, y_pred), 4)}


def majority_baseline(ctx):
    """对照基线：永远判「不重复」。重复类 F1 为 0，宏 F1 只剩类 0 的一半。"""
    test = [r["label"] for r in ctx["rows"] if r["split"] == "test"]
    return {"test_macro_f1": round(common.macro_f1(test, [0] * len(test)), 4)}


# ------------------------------------------------------------
# 1.3 灵敏度：字符 n-gram 长度 n∈{2,3,4} 各完整重训
# ------------------------------------------------------------

def sensitivity_ngram(ctx):
    out = {}
    for n in (2, 3, 4):
        cng_n = {qid: common.en_char_ngrams(t_en, n)
                 for qid, (t_en, _) in ctx["texts"].items()}
        rows = []
        for r in ctx["rows"]:
            a, b = r["a"], r["b"]
            feats = list(r["features"])
            feats[2] = common.jaccard(cng_n[a], cng_n[b])  # 只换字符 n-gram 维
            rows.append({**r, "features": feats})
        x = [r["features"] for r in rows if r["split"] == "train"]
        y = [r["label"] for r in rows if r["split"] == "train"]
        model = common.LogisticRegression().fit(x, y)
        t_n = best_threshold([(model.predict_proba_one(f), lab) for f, lab in zip(x, y)])
        _, metrics = evaluate_split(rows, model, "test", t_n)
        out[str(n)] = {"macro_f1": metrics["macro_f1"], "threshold": metrics["threshold"]}
    return out


# ------------------------------------------------------------
# 1.4 主流程：写 result1.csv 与 results.json 的 q1 节
# ------------------------------------------------------------

def directed_output_pairs(labels, negatives_by_side):
    """正样本对保持附件2 的方向（重复问题 -> 原问题），
    负样本对按构造方向输出，并带上 split 标记。"""
    directed = {}
    for qid, dups, label in labels:
        if label != 1:
            continue
        for dup in dups:
            if dup == qid:
                continue
            directed[(min(qid, dup), max(qid, dup))] = (qid, dup)
    out = []
    for side in ("train", "test"):
        for kind, a, b, label in negatives_by_side[side]:
            if kind == "positive":
                qa, qb = directed[(min(a, b), max(a, b))]
                out.append((side, "known_duplicate", qa, qb, 1))
            else:
                out.append((side, "constructed_negative", a, b, 0))
    return out


def main():
    ctx = prepare()
    model = ctx["model"]

    train_probs = [(model.predict_proba_one(r["features"]), r["label"])
                   for r in ctx["rows"] if r["split"] == "train"]
    threshold = best_threshold(train_probs)
    detail_train, metrics_train = evaluate_split(ctx["rows"], model, "train", threshold)
    detail_test, metrics_test = evaluate_split(ctx["rows"], model, "test", threshold)

    result_rows = directed_output_pairs(
        ctx["labels"],
        {s: [(d["kind"], d["a"], d["b"], d["label"]) for d in (detail_train + detail_test)
             if d["split"] == s] for s in ("train", "test")})
    prob_by_pair = {(min(d["a"], d["b"]), max(d["a"], d["b"])): d["probability"]
                    for d in detail_train + detail_test}

    path = common.result_path("result1.csv")
    with open(path, "w", encoding="utf-8-sig", newline="") as f:
        writer = csv.writer(f)
        writer.writerow(["pair_id", "split", "pair_type", "questionID",
                         "duplicateID", "label", "probability", "predicted_label"])
        for i, (side, kind, qa, qb, label) in enumerate(result_rows, 1):
            prob = prob_by_pair[(min(qa, qb), max(qa, qb))]
            writer.writerow([i, side, kind, qa, qb, label,
                             f"{prob:.6f}", 1 if prob >= threshold else 0])

    results = _load_results()
    results["meta"] = {
        "case_id": "",
        "title": "华中杯十三届 B 题 · 技术问答社区重复问题识别",
        "python": sys.version.split()[0],
        "seed_split": common.SEED_SPLIT, "seed_negative": common.SEED_NEG,
        "runtime_s": ctx["timer"].lap("q1 全流程")["seconds"],
    }
    def _pct(x):
        return round(x * 100, 2)

    results["q1"] = {
        "n_questions": len(ctx["texts"]),
        "n_known_pairs": len(ctx["pairs_pos"]),
        "n_pairs_total": len(result_rows),
        "neg_per_pos": common.NEG_PER_POS,
        "features": common.FEATURE_NAMES,
        "model_weights": [round(w, 4) for w in model.weights],
        "model_intercept": round(model.intercept, 4),
        "split": {
            "test_ratio": common.TEST_RATIO,
            "train_questions": len(ctx["train_q"]),
            "test_questions": len(ctx["test_q"]),
            "train_pairs": metrics_train["n_pairs"],
            "test_pairs": metrics_test["n_pairs"],
            "train_question_ids": sorted(ctx["train_q"]),
            "test_question_ids": sorted(ctx["test_q"]),
        },
        "test_metrics": {**metrics_test,
                         "macro_f1_pct": _pct(metrics_test["macro_f1"]),
                         "f1_class1_pct": _pct(metrics_test["f1_class1"]),
                         "p_class1_pct": _pct(metrics_test["p_class1"]),
                         "r_class1_pct": _pct(metrics_test["r_class1"])},
        "train_metrics": {k: v for k, v in metrics_train.items() if k != "n_pairs"},
        "baselines": {
            "majority": {**majority_baseline(ctx),
                         "test_macro_f1_pct": _pct(majority_baseline(ctx)["test_macro_f1"])},
            "cosine_threshold": {**cosine_threshold_baseline(ctx),
                                 "test_macro_f1_pct": _pct(cosine_threshold_baseline(ctx)["test_macro_f1"])},
        },
        "sensitivity_char_ngram": {n: {**v, "macro_f1_pct": _pct(v["macro_f1"])}
                                   for n, v in sensitivity_ngram(ctx).items()},
    }
    _save_results(results)
    ctx["results"] = results

    print("== 问题一（重复判定分类）==")
    print(f"问题总数 {results['q1']['n_questions']}，已知重复对 {results['q1']['n_known_pairs']}，"
          f"样本对合计 {results['q1']['n_pairs_total']}")
    print(f"切分：训练问题 {results['q1']['split']['train_questions']} / "
          f"测试问题 {results['q1']['split']['test_questions']}，"
          f"训练对 {metrics_train['n_pairs']} / 测试对 {metrics_test['n_pairs']}")
    print(f"测试集：重复类 P={metrics_test['p_class1']} R={metrics_test['r_class1']} "
          f"F1={metrics_test['f1_class1']}，宏 F1={metrics_test['macro_f1']}")
    print(f"对照：多数类宏 F1={results['q1']['baselines']['majority']['test_macro_f1']}，"
          f"余弦阈值宏 F1={results['q1']['baselines']['cosine_threshold']['test_macro_f1']}"
          f"（阈值 {results['q1']['baselines']['cosine_threshold']['threshold']}）")
    print(f"灵敏度（字符 n-gram 长度）: {results['q1']['sensitivity_char_ngram']}")
    print(f"耗时 {results['meta']['runtime_s']}s -> {path.name} + results.json")
    return ctx


def _load_results():
    path = common.result_path("results.json")
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except FileNotFoundError:
        return {}


def _save_results(results):
    path = common.result_path("results.json")
    with open(path, "w", encoding="utf-8") as f:
        json.dump(results, f, ensure_ascii=False, indent=1)


if __name__ == "__main__":
    if len(sys.argv) < 2 or sys.argv[1] not in ("all",):
        print("用法: python q1.py all")
        sys.exit(2)
    main()
