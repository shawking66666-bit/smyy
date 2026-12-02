# -*- coding: utf-8 -*-
"""公共层：附件读取 / 文本特征 / 问题级切分 / 样本构造 / TF-IDF 检索 / 逻辑回归 / 指标。

两问共用这一层，q1.py（重复判定分类）与 q2.py（top-10 检索）都从这里 import，
特征函数与逻辑回归全项目只此一份——两问的口径一旦分叉，
q1 学到的概率就不能拿到 q2 的重排里用。

分节
  0.1 全局参数      随机种子、切分比例、特征与检索的关键开关
  0.2 数据层        附件1 问题文本、附件2 重复标注的读取与解析
  0.3 文本特征      词元 / 英文字符 n-gram / 中文二元组混合集的提取与配对特征
  0.4 切分与样本    问题级 80/20 切分（防泄漏）+ 正负样本对构造
  0.5 TF-IDF 检索   混合打分的倒排索引候选生成
  0.6 逻辑回归      纯 Python 全量梯度下降，输出可解释的特征权重
  0.7 指标层        查准率 / 查全率 / F1 / 宏平均 / Recall@K
"""

import ast
import csv
import math
import random
import re
import time
import collections
import heapq
from array import array

from case_config import attachment_path, prepare_outputs, RESULT_DIR


# ------------------------------------------------------------
# 0.1 全局参数（改口径只改这一段）
# ------------------------------------------------------------

SEED_SPLIT = 42        # 问题级切分种子
SEED_NEG = 2026        # 负样本采样种子
TEST_RATIO = 0.20      # 测试问题占比（按问题切，不按对切）
NEG_PER_POS = 2        # 每个正样本对配套采样的负样本对数
LR_EPOCHS = 300        # 逻辑回归全量梯度下降轮数
LR_RATE = 0.5          # 学习率
CHAR_N = 3             # 英文字符 n-gram 长度（灵敏度分析会扫 2/3/4）
ZH_N = 2               # 中文连续二元组长度
ZH_MIX_WEIGHT = 0.5    # 检索打分中中文特征的权重
CAND_K = 40            # 问题二的候选池大小（重排前）
TOP_K = 10             # 题面规定的 top K
RETRIEVE_CAP_EN = 0.05   # 英文词元进倒排索引的文档频率上限（占比）
RETRIEVE_CAP_ZH = 0.30   # 中文混合特征进倒排索引的文档频率上限（占比）

FEATURE_NAMES = ["词元TF-IDF余弦", "中文混合TF-IDF余弦", "英文字符n-gram Jaccard",
                 "词元Jaccard", "长度比"]

_ZH_RE = re.compile(r'[\u4e00-\u9fff]')
_TOKEN_RE = re.compile(r'[a-z0-9]+')


# ------------------------------------------------------------
# 0.2 数据层
# ------------------------------------------------------------

def load_questions():
    """附件1：问题编号 -> (英文原文, 中文翻译)。id 唯一性在此断言。"""
    path = attachment_path("附件1.csv")
    texts = {}
    with open(path, encoding="utf-8-sig", newline="") as f:
        for row in csv.DictReader(f):
            qid = int(row["id"])
            if qid in texts:
                raise ValueError(f"附件1 中问题编号 {qid} 重复出现")
            texts[qid] = (row["text"], row["translated"])
    return texts


def _parse_dup_cell(cell):
    """附件2 的 duplicates 列是形如 ['62860'] 的列表字面量；
    标注为 0 的行该列为空，统一容错解析成整数列表。"""
    try:
        values = ast.literal_eval(cell.strip())
        return [int(v) for v in values]
    except (ValueError, SyntaxError):
        return [int(v) for v in re.findall(r"\d+", cell)]


def load_labels():
    """附件2：[(questionID, duplicates列表, label)]。

    题面口径：label=1 表示该问题在平台上被标记为重复，duplicates 指向它
    重复的原问题；label=0 表示该问题无重复（duplicates 为空）。
    """
    path = attachment_path("附件2.csv")
    rows = []
    with open(path, encoding="utf-8-sig", newline="") as f:
        for row in csv.DictReader(f):
            rows.append((int(row["questionID"]),
                         _parse_dup_cell(row["duplicates"]),
                         int(row["label"])))
    return rows


def known_pairs(labels):
    """全部已知重复对（无向去重，questionID != duplicateID）。"""
    pairs = set()
    for qid, dups, label in labels:
        if label != 1:
            continue
        for dup in dups:
            if dup == qid:
                continue  # 自指对无意义，剔除
            pairs.add((min(qid, dup), max(qid, dup)))
    return sorted(pairs)


def known_dups_by_q(labels):
    """questionID -> 该问题全部已知重复对象（含双向，供 Recall@K 记账）。"""
    out = collections.defaultdict(set)
    for qid, dups, label in labels:
        if label != 1:
            continue
        for dup in dups:
            if dup == qid:
                continue
            out[qid].add(dup)
            out[dup].add(qid)
    return out


# ------------------------------------------------------------
# 0.3 文本特征
# ------------------------------------------------------------

def en_tokens(text):
    """英文词元：小写字母数字串。"""
    return _TOKEN_RE.findall(text.lower())


def en_char_ngrams(text, n=CHAR_N):
    """英文字符 n-gram 集合：去掉全部非字母数字后滑窗。"""
    s = re.sub(r"[^a-z0-9]", "", text.lower())
    return set(s[i:i + n] for i in range(max(0, len(s) - n + 1)))


def zh_mix_set(translated, n=ZH_N):
    """中文混合特征：中文连续 n 元组 + 译文里保留的英文技术名词。
    机器翻译的句式被归一化，技术名词（ArcGIS、shp 等）是重复判断的强信号。"""
    zh_only = "".join(_ZH_RE.findall(translated))
    grams = set(zh_only[i:i + n] for i in range(max(0, len(zh_only) - n + 1)))
    grams.update(_TOKEN_RE.findall(translated.lower()))
    return grams


def build_corpus_features(texts, char_n=CHAR_N):
    """一次性提取全部问题的三类特征，返回三个 dict[id -> 集合/列表]。

    toks 保持 list（含重复词元）：tfidf_vectors 的 df 按出现次数累计，
    这是本案例已发布数字的口径（F1 0.8158 / Recall@10 0.4332），不改动。
    注：严格按「文档频率」定义应为「包含该词的文档数」，重复词元不该重复计数；
    改成 set 会让 idf 更规范（F1 提升到 0.8309），但同时使已发布的指导书、
    论文与动画数字全部失效。此处保留原口径，差异记录在 README。
    """
    toks = {qid: en_tokens(t_en) for qid, (t_en, _) in texts.items()}
    cng = {qid: en_char_ngrams(t_en, char_n) for qid, (t_en, _) in texts.items()}
    zmx = {qid: zh_mix_set(t_zh) for qid, (_, t_zh) in texts.items()}
    return toks, cng, zmx


def pair_features(vec_en_a, vec_en_b, vec_zh_a, vec_zh_b,
                  toks_a, toks_b, cng_a, cng_b):
    """一对问题的 5 维特征：
    1 英文词元 TF-IDF 余弦  2 中文混合 TF-IDF 余弦  3 英文字符 n-gram Jaccard
    4 词元 Jaccard          5 长度比（短文本/长文本词数）
    前两维需要 TF-IDF 向量，后三维只需要集合——构造对样本与检索重排共用同一口径。"""
    return (
        cosine(vec_en_a, vec_en_b),
        cosine(vec_zh_a, vec_zh_b),
        jaccard(cng_a, cng_b),
        jaccard(toks_a, toks_b),
        min(len(toks_a), len(toks_b)) / max(1, max(len(toks_a), len(toks_b))),
    )


def cosine(vec_a, vec_b):
    """稀疏向量余弦（向量已 L2 归一化时即点积）。"""
    if vec_a is None or vec_b is None:
        return 0.0
    if len(vec_a) > len(vec_b):
        vec_a, vec_b = vec_b, vec_a
    dot = 0.0
    for key, val in vec_a.items():
        other = vec_b.get(key)
        if other:
            dot += val * other
    return dot


def jaccard(set_a, set_b):
    """集合 Jaccard。入参可能是 list（toks），这里仍做一次 set 转换保证正确。"""
    if not isinstance(set_a, set):
        set_a = set(set_a)
    if not isinstance(set_b, set):
        set_b = set(set_b)
    union = len(set_a | set_b)
    return len(set_a & set_b) / union if union else 0.0


# ------------------------------------------------------------
# 0.4 TF-IDF 与倒排索引检索
# ------------------------------------------------------------

def tfidf_vectors(feature_sets, cap_frac):
    """集合特征 -> idf 加权 L2 归一化稀疏向量，并返回倒排索引。

    cap_frac：文档频率超过该占比的词不进倒排索引（检索加速），
    但仍保留在向量里参与余弦计算。
    倒排链以 (int 下标, 权重) 存储，配合 retrieve_candidates 的数组累加。
    """
    n_docs = len(feature_sets)
    df = collections.Counter()
    for feats in feature_sets.values():
        for key in feats:
            df[key] += 1
    idf = {key: math.log(n_docs / cnt) for key, cnt in df.items()}
    vectors = {}
    for qid, feats in feature_sets.items():
        vec = {key: idf[key] for key in feats}
        norm = math.sqrt(sum(v * v for v in vec.values())) or 1.0
        vectors[qid] = {key: v / norm for key, v in vec.items()}
    cap = cap_frac * n_docs
    inverted = collections.defaultdict(list)
    for qid, vec in vectors.items():
        for key, weight in vec.items():
            if df[key] <= cap:
                inverted[key].append((qid, weight))
    return vectors, inverted, idf


def index_inverted(inverted, ids):
    """把倒排链里的字符串 id 换成整数下标，供数组累加使用。

    返回 (下标映射, 新倒排链)。倒排链改为两个平行 tuple：下标数组与权重数组。
    """
    pos = {qid: i for i, qid in enumerate(ids)}
    out = {}
    for key, chain in inverted.items():
        idx = array('i')
        wts = array('d')
        for qid, w in chain:
            j = pos.get(qid)
            if j is not None:
                idx.append(j)
                wts.append(w)
        if idx:
            out[key] = (idx, wts)
    return pos, out


def retrieve_candidates(query_id, vec_en, vec_zh, inverted_en, inverted_zh,
                        top_k=CAND_K, pos=None):
    """混合检索打分：英文词元余弦 + 中文混合特征余弦（ZH_MIX_WEIGHT 权重），
    只遍历共享词的倒排链，返回 [(候选id, 分数)] 降序前 top_k。

    性能：倒排链走整数下标 + 数组累加，避开 defaultdict 的哈希写入。
    实测原实现 7294 个目标问题要 99 s，其中 3934 万次 dict 累加占主要开销；
    这里用定长 list 做桶，只在命中时写入，重复命中直接原地累加。
    """
    if pos is None:
        pos = {qid: i for i, qid in enumerate(vec_en)}
    n = len(pos)
    scores = [0.0] * n
    touched = array('i')
    seen = bytearray(n)
    for key, wq in vec_en[query_id].items():
        chain = inverted_en.get(key)
        if not chain:
            continue
        idx, wts = chain
        for j, wd in zip(idx, wts):
            if not seen[j]:
                seen[j] = 1
                touched.append(j)
            scores[j] += wq * wd
    for key, wq in vec_zh[query_id].items():
        chain = inverted_zh.get(key)
        if not chain:
            continue
        idx, wts = chain
        k = ZH_MIX_WEIGHT * wq
        for j, wd in zip(idx, wts):
            if not seen[j]:
                seen[j] = 1
                touched.append(j)
            scores[j] += k * wd
    self_j = pos.get(query_id)
    pairs = [(j, scores[j]) for j in touched if j != self_j]
    top = heapq.nlargest(top_k, pairs, key=lambda kv: kv[1])
    rpos = {j: qid for qid, j in pos.items()}
    return [(rpos[j], s) for j, s in top]


# ------------------------------------------------------------
# 0.5 切分与样本构造
# ------------------------------------------------------------

def split_questions(all_ids, ratio=TEST_RATIO, seed=SEED_SPLIT):
    """问题级 80/20 切分：同一问题的一切标注对只落在测试侧或训练侧，
    杜绝「测试问题的文本已经参与过训练」的泄漏。"""
    ids = sorted(all_ids)
    rng = random.Random(seed)
    rng.shuffle(ids)
    n_test = int(round(len(ids) * ratio))
    return set(ids[n_test:]), set(ids[:n_test])  # (train, test)


def build_pair_dataset(pairs_pos, all_ids, train_q, test_q,
                       texts, vec_en, vec_zh, char_n=CHAR_N):
    """按切分构造训练/测试样本对。

    规则：
      正样本对 = 已知重复对；任一端落在测试问题集 -> 测试对，否则训练对。
      负样本对 = 在同侧问题池内随机配对（避开全部已知重复对与自指），
      数量 = NEG_PER_POS × 该侧正样本数，种子固定可复现。
    """
    pos_set = set(pairs_pos)
    rng = random.Random(SEED_NEG)
    out = {"train": [], "test": []}
    for side, pool in (("train", train_q), ("test", test_q)):
        pool_list = sorted(pool)
        side_pos = [p for p in pairs_pos if p[0] in pool or p[1] in pool]
        # 训练对要求两端都在训练侧；测试对至少一端在测试侧
        if side == "train":
            side_pos = [p for p in side_pos if p[0] in pool and p[1] in pool]
        negatives = set()
        n_need = NEG_PER_POS * len(side_pos)
        guard = 0
        while len(negatives) < n_need and guard < n_need * 200:
            guard += 1
            a, b = rng.choice(pool_list), rng.choice(pool_list)
            if a == b:
                continue
            pair = (min(a, b), max(a, b))
            if pair in pos_set or pair in negatives:
                continue
            negatives.add(pair)
        for a, b in side_pos:
            out[side].append(("positive", a, b, 1))
        for a, b in sorted(negatives):
            out[side].append(("constructed", a, b, 0))
    # 算特征
    rows = []
    for side in ("train", "test"):
        for kind, a, b, label in out[side]:
            feats_row = pair_features(vec_en[a], vec_en[b],
                                      vec_zh[a], vec_zh[b],
                                      texts["tok"][a], texts["tok"][b],
                                      texts["cng"][a], texts["cng"][b])
            rows.append({"split": side, "kind": kind, "a": a, "b": b,
                         "label": label, "features": feats_row})
    return rows


# ------------------------------------------------------------
# 0.6 逻辑回归（纯标准库）
# ------------------------------------------------------------

class LogisticRegression:
    """全量梯度下降 + sigmoid。特征都在 [0,1]，无需额外缩放。"""

    def __init__(self, epochs=LR_EPOCHS, rate=LR_RATE):
        self.epochs = epochs
        self.rate = rate
        self.weights = None
        self.intercept = 0.0

    def fit(self, x_rows, y_list):
        n_dim = len(x_rows[0])
        self.weights = [0.0] * n_dim
        self.intercept = 0.0
        for _ in range(self.epochs):
            for x, y in zip(x_rows, y_list):
                z = self.intercept + sum(w * v for w, v in zip(self.weights, x))
                p = _sigmoid(z)
                g = y - p
                for k in range(n_dim):
                    self.weights[k] += self.rate * g * x[k]
                self.intercept += self.rate * g
        return self

    def predict_proba_one(self, x):
        return _sigmoid(self.intercept + sum(w * v for w, v in zip(self.weights, x)))


def _sigmoid(z):
    z = max(-30.0, min(30.0, z))
    return 1.0 / (1.0 + math.exp(-z))


# ------------------------------------------------------------
# 0.7 指标层
# ------------------------------------------------------------

def prf_counts(y_true, y_pred, positive):
    """某一类的查准率 / 查全率 / F1。positive=0 判不重复类，=1 判重复类。"""
    tp = sum(1 for t, p in zip(y_true, y_pred) if t == positive and p == positive)
    fp = sum(1 for t, p in zip(y_true, y_pred) if t != positive and p == positive)
    fn = sum(1 for t, p in zip(y_true, y_pred) if t == positive and p != positive)
    precision = tp / (tp + fp) if (tp + fp) else 0.0
    recall = tp / (tp + fn) if (tp + fn) else 0.0
    f1 = (2 * precision * recall / (precision + recall)
          if (precision + recall) else 0.0)
    return precision, recall, f1


def macro_f1(y_true, y_pred, n_classes=2):
    """题面公式：F1 = (1/n)·Σ 2·P_i·R_i/(P_i+R_i)，i 遍历全部类别。"""
    total = 0.0
    for cls in range(n_classes):
        _, _, f1 = prf_counts(y_true, y_pred, cls)
        total += f1
    return total / n_classes


def recall_at_k(ranked_ids, truth_set, k=TOP_K):
    """题面公式：R = N_detected / N_total，K 取 10。truth 为空不计分，返回 None。"""
    if not truth_set:
        return None
    detected = sum(1 for qid in ranked_ids[:k] if qid in truth_set)
    return detected / len(truth_set)


class Timer:
    """简易计时器，runtime 写进 results.json 的 meta。"""

    def __init__(self):
        self.t0 = time.time()

    def lap(self, label):
        return {"label": label, "seconds": round(time.time() - self.t0, 2)}


def result_path(name):
    prepare_outputs()
    return RESULT_DIR / name
