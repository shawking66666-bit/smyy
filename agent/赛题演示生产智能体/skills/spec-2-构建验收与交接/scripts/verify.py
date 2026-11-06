# -*- coding: utf-8 -*-
"""case-fivefolders 验收校验脚本（支撑 §9 可执行验收）

对运行态交付树（或 __build__）跑出 pass/fail 报告，覆盖：
  * 模板未被改写（§9.1）：assets/ 交付面在用模板 SHA-256 比对 asset_baseline.json
  * 路径固定 / 命名一致 / slug·N 一致 / 无冗余副本（§9.1）
  * replay 全内联（§9.1）：replay 无 ../animation/ iframe、无 ANIM_FILES 外链映射、五幕内联（data-act-title≥5）、零外链（离线可还原）
  * 动画数值纪律（§9.1）：动画上屏数字必须能在 data.json/DATA 找到来源键（游离数字判错）；无示意词（约/左右/大概/近似/示意/示例…）
  * 内容深度下限（§9.1）：每份动画 5–8 幕；animation+replay 覆盖 5 板块关键词
 * 内容密度与交互深度（§1.7 / §1.7.1）：每份动画 ≥6 幕、可见正文 ≥2000 字、
   交互调用 ≥5 处且构件种类 ≥3 类（滑块/药丸/步进/可点击表/网格/多选/直方图/折线）
  * 数字同源 / 三通道归因（§9.2）：若 __build__/_stage/data.json 存在则校验每个数值带来源键，禁止 inferred 上屏
  * 语法门禁：动画内联 <script> 过 node --check；_stage/code/ 过 py_compile
  * RUN 导入模式（v2.10.0）：_stage/import_report.json 存在时，交付面为 animation/replay/
    code/result（code/result 从论文智能体 RUN 搬运）；新增导入门禁——imported 哈希复验、
    data.json 数字 ⊆ RUN 证据池、code/result 与 RUN 产物哈希一致

范围裁剪（2026-11-03）：交付面只有 animation 与 replay；code 降级为 _stage/code/ 中间物，
仍参与数字溯源与语法门禁，但不作为交付内容。

用法：
  python verify.py --root <R> --pX <pX> [--phase delivery|build|all] [--selftest]
  python verify.py --selftest            # 故障注入 + 幂等自测（不依赖真实题源）

退出码：0=全部通过；1=有失败项；2=selftest 异常。
"""
import argparse
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile

# 交付面（2026-11-03 范围裁剪：只交付动画与复现）
FOLDERS = ["animation", "replay"]
# RUN 导入模式交付面（v2.10.0 分工改造）：_stage/import_report.json 存在时，
# code / result 从论文智能体 RUN 目录搬运进交付面，本包不自主实算。
FOLDERS_IMPORT = ["animation", "replay", "code", "result"]
IMPORT_REPORT = "import_report.json"
# 数据通道中间物：落 __build__/_stage/<name>/，参与溯源与语法门禁，但不进交付面
STAGE_ONLY = ["code"]

# 活跃模板：只比对交付面在用的模板，其余模板保留在基线中但不再强制校验
ACTIVE_TEMPLATES = {"animation": "animation-shell.html", "replay": "replay-shell.html"}

NODE = shutil.which("node")            # 缺 node 时跳过 JS 语法校验（不判 fail）
PY = shutil.which("python") or shutil.which("python3")   # 缺失时跳过 py_compile 校验

RESULTS = []

# 内容深度下限：5 板块关键词覆盖（对 animation+replay 文本做 OR 命中，缺板块判错）。
# 关键词为可调白名单；任一板块无任一关键词命中即视为该板块缺失（深度不足）。
CONTENT_PLATES = {
    "题面与背景": ["题面", "背景", "赛题", "任务", "目标", "题意", "问题一", "问题二", "问题三", "问题四"],
    "数据与附件": ["附件", "数据", "样本", "字段", "规模", "实测", "记录", "占比", "消费", "点击", "关键词"],
    "建模与指标": ["模型", "指标", "约束", "目标函数", "决策变量", "分类", "权重", "阈值", "求解", "建模"],
    "结论与判断": ["结论", "关键", "建议", "由此", "判断", "最优", "策略", "因此"],
    "灵敏度与稳健": ["灵敏", "稳健", "扰动", "鲁棒", "敏感性", "稳健性", "阈值"],
}

# 示意词：动画上屏文案出现即判错（应为真实运行值，不允许「约/左右/示例」等示意性表述）。
ILLUST_WORDS = ["约", "左右", "大概", "大致", "近似", "约莫", "估计", "示意", "示例",
                "大约", "估", "约数", "粗略", "示意性", "示例性", "示意数据"]

# 良性字面量白名单：场景静态文案中允许不来自 data.json 的数字（序数/计数/年份/整百百分比等）。
NUM_WHITELIST = set([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 100, 2024, 2025, 2026, 2027])

# 内容密度与交互深度下限（spec §1.7 / §1.7.1）：
# 低于下限说明这一问没讲透或交互只是装饰，应当补幕 / 补论据 / 补交互，而不是放宽阈值。
MIN_SCENES = 6
MIN_ANIM_CHARS = 2000
MIN_INTERACTIONS = 5
MIN_INTERACTION_KINDS = 3
# 交互构件调用点（在内联 <script> 中统计；由 assets/animation-interactions.js 提供实现）
# 用负向后视排除构件自身的定义行（function mkStep(…），只数真实调用点
INTERACTION_PATTERNS = {
    "滑块": r"(?<!function )\bmkSlider\s*\(",
    "药丸": r"(?<!function )\bmkPills\s*\(",
    "步进播放器": r"(?<!function )\bmkStep\s*\(",
    "可点击表格": r"(?<!function )\bmkTable\s*\(",
    "网格热力": r"(?<!function )\bmkHeat\s*\(",
    "多选开关": r"(?<!function )\bmkCheck\s*\(",
    "可点击直方图": r"(?<!function )\bhist\s*\(",
    "折线": r"(?<!function )\bcurveChart\s*\(",
}


def rec(name, ok, detail=""):
    RESULTS.append((name, bool(ok), detail))
    mark = "✓" if ok else "✗"
    print("%s %-46s %s" % (mark, name, detail))


def script_dir():
    return os.path.dirname(os.path.abspath(__file__))


def agent_dir():
    # skills/<skill>/scripts/../../.. = Agent 包根（skills 双源副本，见 SYNC.md；tools/ 侧为两级父目录）
    return os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))


def knowledge_refs():
    return os.path.join(agent_dir(), "knowledge", "references")


def knowledge_assets():
    return os.path.join(agent_dir(), "knowledge", "assets")


# --------------------------------------------------------------------------- #
def check_template_hash():
    refs = os.path.join(knowledge_refs(), "asset_baseline.json")
    assets = knowledge_assets()
    if not os.path.isfile(refs):
        rec("模板基线文件存在", False, "缺少 asset_baseline.json")
        return
    base = json.load(open(refs, encoding="utf-8"))["assets"]
    # 只比对交付面在用的模板：guide / result / code 模板已不产出，其字节变化不应判 fail
    base = {k: v for k, v in base.items() if k in set(ACTIVE_TEMPLATES.values())}
    all_ok = True
    for name, meta in base.items():
        p = os.path.join(assets, name)
        h = hashlib.sha256()
        with open(p, "rb") as f:
            for b in iter(lambda: f.read(65536), b""):
                h.update(b)
        ok = h.hexdigest() == meta["sha256"]
        all_ok = all_ok and ok
        rec("模板未被改写: %s" % name, ok, "sha256 一致" if ok else "diff≠0（模板被改）")
    rec("模板未被改写(汇总)", all_ok)


def _list_files(d):
    out = []
    if os.path.isdir(d):
        for root, dirs, files in os.walk(d):
            dirs[:] = [x for x in dirs if x != "__pycache__"]   # 跳过编译缓存
            for f in files:
                if f.endswith(".pyc"):
                    continue
                out.append(os.path.relpath(os.path.join(root, f), d))
    return out


def _read_text(p):
    try:
        with open(p, "r", encoding="utf-8", errors="ignore") as f:
            return f.read()
    except Exception:
        return ""


def _extract_brace_block(t, anchor):
    """从 t 中 anchor 之后找到第一个 '{'，做括号匹配（跳过字符串字面量）返回整块。"""
    idx = t.find(anchor)
    if idx < 0:
        return None
    b = t.find("{", idx)
    if b < 0:
        return None
    depth = 0
    in_s = None
    i = b
    n = len(t)
    while i < n:
        c = t[i]
        if in_s:
            if c == "\\":
                i += 2
                continue
            if c == in_s:
                in_s = None
            i += 1
            continue
        if c in ('"', "'"):
            in_s = c
        elif c == "{":
            depth += 1
        elif c == "}":
            depth -= 1
            if depth == 0:
                return t[b:i + 1]
        i += 1
    return None


def check_replay_inline(tree, files):
    """§9.1 replay 全内联硬检查：无 ../animation/ iframe、无 ANIM_FILES 外链映射、
    五幕内联（data-act-title≥5）、零外链（离线可还原）。"""
    replay_files = files.get("replay", [])
    if not replay_files:
        return
    rt_all = "\n".join(_read_text(os.path.join(tree, "replay", fn)) for fn in replay_files)

    # 1) 无 iframe 指向 animation（外部挂载，含 ../animation/ 与 animation/ 两种相对写法）
    iframe_hits = re.findall(r'<iframe[^>]*src=[^>]*animation', rt_all, re.I)
    iframe_any = re.findall(r'<iframe', rt_all, re.I)
    rec("replay 无 ../animation/ iframe（§9.1）", not iframe_hits,
        ("发现 %s" % iframe_hits[:5]) if iframe_hits else ("无 iframe" if not iframe_any else "iframe 不含 animation"))

    # 2) 无 ANIM_FILES 外链映射（旧机制，已全部内联）
    has_anim_files = bool(re.search(r'ANIM_FILES\s*=', rt_all))
    rec("replay 无 ANIM_FILES 外链映射（§9.1）", not has_anim_files,
        "仍存在 ANIM_FILES 映射" if has_anim_files else "已内联，无 ANIM_FILES")

    # 3) 五幕内联：data-act-title 计数 ≥5
    acts = re.findall(r'data-act-title=', rt_all)
    rec("replay 五幕内联（data-act-title≥5）（§9.1）", len(acts) >= 5,
        "%d 幕内联" % len(acts))

    # 4) 离线可还原：零外链（NS 白名单除外）
    ext_links = 0
    ext_hits = []
    NS_WHITELIST = ("http://www.w3.org/2000/svg", "http://www.w3.org/1999/xlink")
    for fn in replay_files:
        t = _read_text(os.path.join(tree, "replay", fn))
        for m in re.finditer(r'https?://[^\s"\'<>)+]+', t, re.I):
            url = m.group(0)
            if not any(url.startswith(w) for w in NS_WHITELIST):
                ext_links += 1
                ext_hits.append(url)
        if re.search(r'cdn\.|unpkg|jsdelivr|d3\.js|echarts', t, re.I):
            ext_links += 1
    rec("replay 离线可还原（零外链）（§9.1）", ext_links == 0,
        ("%d 处外链: %s" % (ext_links, ext_hits[:5])) if ext_links else "无 http/cdn/d3/echarts")


def check_structure(root, pX, phase):
    """结构类：路径固定 / 命名 / slug·N / 冗余 / replay 映射。"""
    tree = os.path.join(root, pX) if phase == "delivery" else os.path.join(root, pX, "__build__")
    if not os.path.isdir(tree):
        # finalize 成功后 __build__ 已被事务性删除，此时 build 阶段无对象可查：
        # 若运行态交付树已存在，视为该阶段已完成并跳过，不应判失败（否则 --phase all 恒定报 1 项失败）。
        if phase == "build" and os.path.isdir(os.path.join(root, pX)):
            rec("交付树存在(%s)" % phase, True, "finalize 已删除 __build__，build 阶段跳过")
            return
        rec("交付树存在(%s)" % phase, False, "未找到 %s" % tree)
        return
    # 交付面集合：RUN 导入形态为四文件夹（code/result 从 RUN 搬运）
    imp = in_import_mode(root, pX, phase)
    folders = FOLDERS_IMPORT if imp else FOLDERS
    missing = [f for f in folders if not os.path.isdir(os.path.join(tree, f))]
    rec("路径固定: 交付面齐全(%s)" % phase, not missing,
        ("缺 %s" % ",".join(missing)) if missing else ("/".join(folders) + ("（RUN 导入）" if imp else "")))

    files = {f: _list_files(os.path.join(tree, f)) for f in folders}
    stage_files = {f: _list_files(os.path.join(tree, "_stage", f)) for f in STAGE_ONLY}

    # slug / N 一致性：replay 文件名形如 <slug>_replay_v<N>.html
    # （animation 为 01_..05_ 序号命名，本身不带 slug，故 slug/N 由 replay 单方面锚定）
    slug_re = re.compile(r'^(.+?)_replay_v(\d+)\.html$')
    slugs, vers, unnamed = set(), set(), []
    for fn in files.get("replay", []):
        m = slug_re.match(fn)
        if m:
            slugs.add(m.group(1))
            vers.add(int(m.group(2)))
        else:
            unnamed.append(fn)
    rec("replay 命名 <slug>_replay_v<N>.html", bool(files.get("replay")) and not unnamed,
        ("未按规范命名: %s" % unnamed) if unnamed else ("%d 份" % len(files.get("replay", []))))
    rec("slug 一致(交付面同前缀)", len(slugs) <= 1,
        ("slug=%s" % sorted(slugs)) if slugs else "无 _replay 命名文件")
    rec("版本号 N 统一(同一次交付)", len(vers) <= 1,
        ("N=%s" % sorted(vers)) if vers else "无 _vN 文件")

    # 动画 01_..05_ 且每个文件内 data-title 不重复（每幕唯一）
    anim = files["animation"]
    anim_ok = len(anim) == 5 and all(re.match(r'0[1-5]_', os.path.basename(x)) for x in anim)
    rec("动画 5 份命名 01_..05_", anim_ok, "%d 份" % len(anim))
    per_file_dup = 0
    total_scenes = 0
    for x in anim:
        ts = re.findall(r'data-title="([^"]+)"', _read_text(os.path.join(tree, "animation", x)))
        total_scenes += len(ts)
        if len(ts) != len(set(ts)):
            per_file_dup += 1
    rec("animation 5–8 幕/文件 且 data-title 唯一",
        (per_file_dup == 0 and 5 <= total_scenes / max(len(anim), 1) <= 8) if anim else True,
        ("%d 文件内幕标题重复" % per_file_dup) if per_file_dup else ("%d 幕/文件，均唯一" % (total_scenes // max(len(anim), 1))))

    # 冗余副本：中间物层 _stage/code 不应有 _01_ 后缀（交付面已无 code/guide/result）
    redundant = []
    for f, fns in stage_files.items():
        for fn in fns:
            if re.search(r'_01_', fn):
                redundant.append("_stage/%s/%s" % (f, fn))
    rec("无冗余副本(_01_)", not redundant,
        ("发现 %s" % redundant) if redundant else "_stage/code 无 _01_")

    # 数据通道：animation 的上屏数字须有出处处凭证。
    # 独立实算模式：_stage/code/（或历史 code/）实算脚本；RUN 导入模式：_stage/imported/代码/。
    if files.get("animation"):
        if imp:
            imp_code = os.path.join(tree, "_stage", "imported", "代码")
            n_imp = sum(1 for fn in os.listdir(imp_code) if fn.endswith(".py")) if os.path.isdir(imp_code) else 0
            rec("RUN 导入证据就位(imported/代码)", n_imp > 0,
                "%d 份求解脚本" % n_imp if n_imp else "imported/代码/ 缺 .py，重跑 import_results.py")
        else:
            n_stage = sum(1 for fns in stage_files.values() for fn in fns if fn.endswith(".py"))
            legacy = os.path.join(tree, "code")
            n_legacy = sum(1 for fn in os.listdir(legacy) if fn.endswith(".py")) if os.path.isdir(legacy) else 0
            rec("实算脚本存在(数字有附件实算通道)", (n_stage + n_legacy) > 0,
                ("_stage/code %d 份、历史 code/ %d 份" % (n_stage, n_legacy)) if (n_stage + n_legacy)
                else "无 .py（数字缺少附件实算通道）")
            # 结构项：code 已不占交付面，顶层出现 code/ 说明是裁剪前的旧结构，须迁移到 _stage/code/
            rec("交付面不含 code(已下沉 _stage)", n_legacy == 0,
                ("顶层仍有 code/（旧结构，须迁移到 _stage/code/）" if n_legacy else "code 仅在中间物层"))

    # RUN 导入模式：code/result 交付面命名与 replay 的 slug·N 交叉对齐
    if imp:
        code_fns = [fn for fn in files.get("code", []) if fn.endswith(".py")]
        res_html = [fn for fn in files.get("result", []) if fn.endswith(".html")]
        res_md = [fn for fn in files.get("result", []) if fn.endswith(".md")]
        rec("导入模式: code/ 恰 1 份 <slug>_code_v<N>.py", len(code_fns) == 1, ", ".join(code_fns) or "无")
        rec("导入模式: result/ 恰 1 份论文 HTML", len(res_html) == 1, ", ".join(res_html) or "无")
        rec("导入模式: result/ 恰 1 份支撑材料 MD", len(res_md) == 1, ", ".join(res_md) or "无")
        rs = next(iter(slugs), None)
        rv = next(iter(vers), None)

        def _base_slug(s):
            return re.sub(r'^p\d+_', '', s or "")   # replay 带题号前缀 <pX>_<slug>

        other = set()
        for fn in code_fns + res_html + res_md:
            m = re.match(r'^(.+?)_.*_v(\d+)\.(?:py|html|md)$', fn)
            if m:
                other.add((_base_slug(m.group(1)), int(m.group(2))))
        aligned = bool(other) and rs is not None and rv is not None and \
            all(s == _base_slug(rs) and v == rv for s, v in other)
        rec("导入模式: code/result 与 replay slug·N 对齐", aligned,
            ("replay=%s v%s" % (rs, rv)) if aligned else "slug/N 不一致")

    # 单文件零外链零构建（SVG 命名空间 http://www.w3.org/2000/svg 是 XML 标识，非网络请求，白名单排除）
    ext_links = 0
    ext_hits = []
    NS_WHITELIST = ("http://www.w3.org/2000/svg", "http://www.w3.org/1999/xlink")
    for f in folders:
        for fn in files[f]:
            if fn.lower().endswith((".html", ".md")):
                t = _read_text(os.path.join(tree, f, fn))
                for m in re.finditer(r'https?://[^\s"\'<>)+]+', t, re.I):
                    url = m.group(0)
                    if not any(url.startswith(w) for w in NS_WHITELIST):
                        ext_links += 1
                        ext_hits.append(url)
                if re.search(r'cdn\.|unpkg|jsdelivr|d3\.js|echarts', t, re.I):
                    ext_links += 1
    rec("全部单文件零外链零构建", ext_links == 0,
        ("%d 处外链: %s" % (ext_links, ext_hits[:5])) if ext_links else "无 http/cdn/d3/echarts")

    # replay 全内联硬检查（§9.1）：无 ../animation/ iframe、无 ANIM_FILES 外链映射、五幕内联、离线可还原
    check_replay_inline(tree, files)


def resolve_data_json(root, pX):
    """定位溯源凭证 data.json。

    生成阶段位于 {pX}/__build__/_stage/data.json；finalize 会把 _stage 随交付树
    整体提交到 {pX}/_stage 并删除 __build__，此时须回退到交付态路径，否则
    delivery 阶段必然误判「缺少 data.json」。
    """
    cand = [
        os.path.join(root, pX, "__build__", "_stage", "data.json"),
        os.path.join(root, pX, "_stage", "data.json"),
    ]
    for p in cand:
        if os.path.isfile(p):
            return p
    return cand[0]


# --------------------------------------------------------------------------- #
# RUN 导入模式（v2.10.0 分工改造）：结果与代码由论文智能体 RUN 目录产出
# --------------------------------------------------------------------------- #
def tree_base(root, pX, phase):
    return os.path.join(root, pX) if phase == "delivery" else os.path.join(root, pX, "__build__")


def import_report_path(root, pX, phase):
    return os.path.join(tree_base(root, pX, phase), "_stage", IMPORT_REPORT)


def in_import_mode(root, pX, phase):
    return os.path.isfile(import_report_path(root, pX, phase))


_IRM_MOD = None


def _import_results_mod():
    """加载同目录 import_results.py（trace 解析 / 数值集合提取单一实现，双源副本各取同目录）。"""
    global _IRM_MOD
    if _IRM_MOD is None:
        import importlib.util
        sp = importlib.util.spec_from_file_location(
            "cf_import_results", os.path.join(script_dir(), "import_results.py"))
        m = importlib.util.module_from_spec(sp)
        sp.loader.exec_module(m)
        _IRM_MOD = m
    return _IRM_MOD


def _sha256(p):
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for blk in iter(lambda: f.read(65536), b""):
            h.update(blk)
    return h.hexdigest()


def _typed_numbers(obj):
    nums = set()

    def _c(o):
        if isinstance(o, dict):
            for v in o.values():
                _c(v)
        elif isinstance(o, list):
            for x in o:
                _c(x)
        elif isinstance(o, (int, float)) and not isinstance(o, bool):
            nums.add(float(o))
    _c(obj)
    return nums


def check_data_channel(root, pX):
    """三通道归因 + 数字同源：校验 data.json（生成态 / 交付态均可）。"""
    dj = resolve_data_json(root, pX)
    if not os.path.isfile(dj):
        rec("三通道 data.json 存在", False,
            "未生成 data.json（应为 __build__/_stage/data.json 或 finalize 后的 _stage/data.json）")
        return
    try:
        data = json.load(open(dj, encoding="utf-8"))
    except Exception as e:
        rec("data.json 可解析", False, str(e))
        return
    rec("data.json 可解析", True)
    ALLOWED = {"cite", "data", "derived"}
    bad = []
    for k, v in data.items():
        ch = (v.get("channel") if isinstance(v, dict) else None) if isinstance(data, dict) else None
        if isinstance(v, dict) and "channel" in v:
            if v["channel"] not in ALLOWED:
                bad.append("%s:%s" % (k, v["channel"]))
        elif isinstance(data, dict) and k == "values":
            for kk, vv in v.items():
                if isinstance(vv, dict) and vv.get("channel") not in ALLOWED:
                    bad.append("%s:%s" % (kk, vv.get("channel")))
    rec("三通道归因(无 inferred 上屏)", not bad, ("禁止上屏: %s" % bad) if bad else "全部 cite/data/derived")


def check_animation_data_sourcing(root, pX, phase):
    """§9.1 动画数值纪律：上屏数字必须能在 data.json/DATA 找到来源键（游离数字判错）；
    静态文案无示意词（约/左右/大概/近似/示意/示例…）。"""
    tree = os.path.join(root, pX) if phase == "delivery" else os.path.join(root, pX, "__build__")
    anim_dir = os.path.join(tree, "animation")
    if not os.path.isdir(anim_dir):
        return
    anim_files = [f for f in os.listdir(anim_dir) if f.endswith(".html")]
    if not anim_files:
        return

    # 来源数字池：data.json（权威）全量数字 + 各动画内联 DATA 块数字（镜像）
    pool = set()
    dj = resolve_data_json(root, pX)
    data_json_present = os.path.isfile(dj)
    if data_json_present:
        try:
            data = json.load(open(dj, encoding="utf-8"))
        except Exception as e:
            rec("data.json 可解析(animation 溯源)", False, str(e))
            data = None
        if data is not None:
            def collect(o):
                if isinstance(o, dict):
                    for v in o.values():
                        collect(v)
                elif isinstance(o, list):
                    for x in o:
                        collect(x)
                elif isinstance(o, (int, float)) and not isinstance(o, bool):
                    pool.add(o)
                # 注意：字符串值（含 cite 叙述）不扫数字进池，避免掩盖写死数字；
                # 被引用的数字须以 typed 字段（int/float）形式落在 data.json。
            collect(data)
    else:
        rec("animation 溯源依赖 data.json 存在", False,
            "缺少 data.json（data.json 须先于 animation 生成，见 finalize 硬门禁）")

    bad_nums = []
    illust_hits = []
    for fn in anim_files:
        t = _read_text(os.path.join(anim_dir, fn))
        # 内联 DATA 块数字并入来源池
        block = _extract_brace_block(t, "const DATA")
        if block:
            for mm in re.finditer(r"-?\d+(?:\.\d+)?", block):
                try:
                    pool.add(float(mm.group(0)))
                except Exception:
                    pass
        # 场景静态文本：去 <script>/<style>/<div class="formula"> 与所有标签，只留可见文案
        # （否则 <meta charset="utf-8"> 会被误识为数字 -8；属性里的数字也不算上屏数字）
        body = t
        body = re.sub(r"<script.*?</script>", "", body, flags=re.S)
        body = re.sub(r"<style.*?</style>", "", body, flags=re.S)
        body = re.sub(r'<div class="formula">.*?</div>', "", body, flags=re.S)
        body = re.sub(r"<[^>]+>", " ", body)
        # 示意词扫描
        for w in ILLUST_WORDS:
            if w in body:
                illust_hits.append((fn, w))
        # 静态数字抽取：上屏数字须能在 pool 找到来源键（兼容百分比换算 13.8% ↔ 0.138）
        for m in re.finditer(r"-?\d+(?:\.\d+)?%?", body):
            raw = m.group(0)
            val = float(raw.rstrip("%"))
            if val in pool or (val / 100.0) in pool or (val * 100.0) in pool:
                continue
            if val in NUM_WHITELIST:
                continue
            bad_nums.append((fn, raw))

    rec("动画上屏数字均可溯源(data.json/DATA 来源键)", not bad_nums,
        ("游离数字(疑似写死): %s" % sorted(set(b for _, b in bad_nums))) if bad_nums else "全部数字有来源")
    rec("动画无示意词", not illust_hits,
        ("示意词: %s" % sorted(set(w for _, w in illust_hits))) if illust_hits else "无约/左右/示例等示意词")


def check_content_plates(root, pX, phase):
    """§9.1 内容深度下限：对 animation+replay 文本做 5 板块关键词覆盖（缺板块判错）。

    交付面裁剪后 guide / result 不再产出，板块覆盖改由动画与复现两份文本共同承担。
    """
    tree = os.path.join(root, pX) if phase == "delivery" else os.path.join(root, pX, "__build__")
    texts = []
    for f in ("animation", "replay"):
        d = os.path.join(tree, f)
        if os.path.isdir(d):
            for fn in os.listdir(d):
                if fn.endswith((".html", ".md")):
                    texts.append(_read_text(os.path.join(d, fn)))
    blob = "\n".join(texts)
    if not blob.strip():
        return
    miss = []
    for plate, kws in CONTENT_PLATES.items():
        if not any(k in blob for k in kws):
            miss.append(plate)
    rec("内容深度: 5 板块关键词覆盖", not miss,
        ("缺板块: %s" % miss) if miss else "5 板块均覆盖")


def check_animation_depth(root, pX, phase):
    """§1.7 / §1.7.1 内容密度与交互深度下限（2026-11-03 新增硬门禁）。

    判据（逐份动画实测，任一不满足即判错）：
      * 幕数 ≥ MIN_SCENES(6)
      * 去 <script>/<style> 后的可见正文 ≥ MIN_ANIM_CHARS(2000) 字
      * 交互构件调用 ≥ MIN_INTERACTIONS(5) 处
      * 交互构件种类 ≥ MIN_INTERACTION_KINDS(3) 类

    交互构件由 JS 动态生成，静态 HTML 里数不到，故从内联 <script> 里统计调用点。
    """
    tree = os.path.join(root, pX) if phase == "delivery" else os.path.join(root, pX, "__build__")
    anim_dir = os.path.join(tree, "animation")
    if not os.path.isdir(anim_dir):
        return
    files = sorted(f for f in os.listdir(anim_dir) if f.endswith(".html"))
    if not files:
        return

    bad_scene, bad_chars, bad_int, bad_kind = [], [], [], []
    detail = []
    for fn in files:
        t = _read_text(os.path.join(anim_dir, fn))
        scenes = len(re.findall(r'class="scene"', t))
        body = re.sub(r"<script.*?</script>", "", t, flags=re.S)
        body = re.sub(r"<style.*?</style>", "", body, flags=re.S)
        body = re.sub(r"<[^>]+>", " ", body)
        chars = len(re.sub(r"\s+", " ", body).strip())
        # 交互调用点：以内联脚本里的构件调用为准
        script = "\n".join(re.findall(r"<script[^>]*>(.*?)</script>", t, flags=re.S))
        hits = {k: len(re.findall(p, script)) for k, p in INTERACTION_PATTERNS.items()}
        n_call = sum(hits.values())
        n_kind = sum(1 for v in hits.values() if v)
        detail.append("%s: %d幕/%d字/%d处%d类" % (fn, scenes, chars, n_call, n_kind))
        if scenes < MIN_SCENES:
            bad_scene.append("%s(%d)" % (fn, scenes))
        if chars < MIN_ANIM_CHARS:
            bad_chars.append("%s(%d)" % (fn, chars))
        if n_call < MIN_INTERACTIONS:
            bad_int.append("%s(%d)" % (fn, n_call))
        if n_kind < MIN_INTERACTION_KINDS:
            bad_kind.append("%s(%d)" % (fn, n_kind))

    rec("内容密度: 每份动画幕数≥%d" % MIN_SCENES, not bad_scene,
        ("不足: %s" % ", ".join(bad_scene)) if bad_scene else " | ".join(detail))
    rec("内容密度: 每份动画可见正文≥%d字" % MIN_ANIM_CHARS, not bad_chars,
        ("不足: %s" % ", ".join(bad_chars)) if bad_chars else "均达标")
    rec("交互深度: 每份动画交互调用≥%d处" % MIN_INTERACTIONS, not bad_int,
        ("不足: %s" % ", ".join(bad_int)) if bad_int else "均达标")
    rec("交互深度: 每份动画构件种类≥%d类" % MIN_INTERACTION_KINDS, not bad_kind,
        ("不足: %s" % ", ".join(bad_kind)) if bad_kind else "均达标")


def check_syntax(root, pX, phase):
    """内联 <script> 过 node --check（animation + replay）；_stage/code/ 过 py_compile。

    replay 必须一并纳入：它的五幕内容由内联脚本在 shadow DOM 内动态构建，
    脚本一旦语法错误整个复现页就是白屏，而此前只扫 animation 会漏掉这一档。
    py_compile 跟随 code 的降级：主目录 code/ 与中间物层 _stage/code/ 都要扫。
    """
    tree = os.path.join(root, pX) if phase == "delivery" else os.path.join(root, pX, "__build__")
    if NODE and os.path.isfile(NODE):
        for sub in ("animation", "replay"):
            d = os.path.join(tree, sub)
            if not os.path.isdir(d):
                continue
            for fn in sorted(os.listdir(d)):
                if not fn.endswith(".html"):
                    continue
                t = _read_text(os.path.join(d, fn))
                scripts = re.findall(r"<script>(.*?)</script>", t, re.S)
                for i, s in enumerate(scripts):
                    if not s.strip():
                        continue
                    with tempfile.NamedTemporaryFile("w", suffix=".js", delete=False, encoding="utf-8") as tf:
                        tf.write(s); tmp = tf.name
                    r = subprocess.run([NODE, "--check", tmp], capture_output=True, text=True)
                    os.unlink(tmp)
                    rec("node --check: %s/%s#%d" % (sub, fn, i), r.returncode == 0,
                        (r.stderr.strip().splitlines()[-1] if r.returncode else "OK"))
    # py_compile：中间物层 _stage/code/（当前形态）+ 交付根目录 code/（历史交付树兼容）
    # 产物落 cfile 到临时目录：默认的 py_compile 会在源文件旁写 __pycache__，
    # 把编译缓存留在交付树里（`-B` 对 py_compile 无效），属产物污染。
    code_dirs = [os.path.join(tree, "_stage", f) for f in STAGE_ONLY] + [os.path.join(tree, "code")]
    for code_dir in code_dirs:
        if not (os.path.isdir(code_dir) and PY and os.path.isfile(PY)):
            continue
        for fn in sorted(os.listdir(code_dir)):
            if not fn.endswith(".py"):
                continue
            fd, tmp = tempfile.mkstemp(suffix=".pyc")
            os.close(fd)
            r = subprocess.run(
                [PY, "-c", "import py_compile,sys; py_compile.compile(sys.argv[1], cfile=sys.argv[2], doraise=True)",
                 os.path.join(code_dir, fn), tmp], capture_output=True, text=True)
            if os.path.isfile(tmp):
                os.unlink(tmp)
            rec("py_compile: %s" % os.path.relpath(os.path.join(code_dir, fn), tree).replace("\\", "/"),
                r.returncode == 0, (r.stderr.strip().splitlines()[-1] if r.returncode else "OK"))


# --------------------------------------------------------------------------- #
def check_import_provenance(root, pX, phase):
    """RUN 导入模式门禁（v2.10.0 分工改造）：

      1) 导入报告存在且 status=pass（import_results.py 的结论）
      2) imported/数据+图表 逐文件 sha256 复验（防导入后被手改）
      3) data.json 全部数值 ⊆ RUN 证据池（imported/数据 文本数值 + trace claim 值）——数字零现算
      4) code/ 与 imported/代码/ 哈希一致、result/ 论文 HTML 与 paper.html 哈希一致——搬运未改写
    """
    tree = tree_base(root, pX, phase)
    stage = os.path.join(tree, "_stage")
    rp = import_report_path(root, pX, phase)
    if not os.path.isfile(rp):
        rec("RUN 导入报告存在", False, "缺 %s" % os.path.relpath(rp, tree).replace("\\", "/"))
        return
    rec("RUN 导入报告存在", True)
    try:
        rep = json.load(open(rp, encoding="utf-8"))
        rec("RUN 导入报告可解析", True)
    except Exception as e:
        rec("RUN 导入报告可解析", False, str(e))
        return
    rec("RUN 导入状态 pass", rep.get("status") == "pass", "status=%s" % rep.get("status"))

    imp = os.path.join(stage, "imported")

    # 2) manifest 哈希复验
    mf = os.path.join(imp, "数据", "manifest.json")
    if os.path.isfile(mf):
        try:
            manifest = json.load(open(mf, encoding="utf-8"))
            bad = []
            for e in manifest.get("files", []):
                p = os.path.join(imp, e["path"].replace("/", os.sep))
                if not os.path.isfile(p) or _sha256(p) != e.get("sha256"):
                    bad.append(e["path"])
            rec("imported 数据/图表哈希复验一致", not bad,
                (str(bad[:5]) + (" 等 %d" % len(bad) if len(bad) > 5 else "")) if bad
                else "%d 份全部一致" % len(manifest.get("files", [])))
        except Exception as e:
            rec("imported manifest 可解析", False, str(e))
    else:
        rec("imported manifest 存在", False, "缺 数据/manifest.json，重跑 import_results.py")

    # 3) data.json 数字 ⊆ RUN 证据池
    irm = _import_results_mod()
    pool = set()
    for sub in ("数据", "图表"):
        d = os.path.join(imp, sub)
        if not os.path.isdir(d):
            continue
        for r, _, fs in os.walk(d):
            for fn in fs:
                p = os.path.join(r, fn)
                if p.lower().endswith(irm.TEXT_SUFFIX):
                    pool |= irm.numbers_in_text(_read_text(p))
    tp = os.path.join(imp, "论文", "paper_trace.yaml")
    if os.path.isfile(tp):
        for c in (irm.parse_trace(tp).get("claims") or []):
            try:
                pool.add(float(c.get("value")))
            except (TypeError, ValueError):
                pass
    dj = resolve_data_json(root, pX)
    if os.path.isfile(dj):
        try:
            data = json.load(open(dj, encoding="utf-8"))
            nums = _typed_numbers(data)
            bad = sorted(v for v in nums if not (v in pool or v / 100.0 in pool or v * 100.0 in pool))
            rec("data.json 数字全部溯源到 RUN 证据池", not bad,
                ("现算嫌疑: %s" % bad[:8]) if bad else "%d 个数值全部命中证据池" % len(nums))
        except Exception as e:
            rec("data.json 可解析(导入溯源)", False, str(e))
    else:
        rec("data.json 存在(导入溯源)", False, "缺 data.json，animation 数字无从溯源")

    # 4) code / result 与 RUN 产物哈希一致
    code_dir = os.path.join(tree, "code")
    imp_code = os.path.join(imp, "代码")
    if os.path.isdir(code_dir) and os.path.isdir(imp_code):
        imp_hashes = {_sha256(os.path.join(imp_code, fn)) for fn in os.listdir(imp_code) if fn.endswith(".py")}
        mism = [fn for fn in os.listdir(code_dir)
                if fn.endswith(".py") and _sha256(os.path.join(code_dir, fn)) not in imp_hashes]
        rec("code/ 与 RUN 代码哈希一致(搬运未改写)", not mism,
            ("改写: %s" % mism) if mism else "全部一致")
    paper = os.path.join(imp, "论文", "paper.html")
    res_dir = os.path.join(tree, "result")
    if os.path.isfile(paper) and os.path.isdir(res_dir):
        ph = _sha256(paper)
        hit = next((fn for fn in os.listdir(res_dir)
                    if fn.endswith(".html") and _sha256(os.path.join(res_dir, fn)) == ph), None)
        rec("result/ 论文与 RUN paper.html 哈希一致", hit is not None,
            hit or "无哈希匹配（result 须为 paper.html 原样改名）")


def run_verify(root, pX, phase):
    check_template_hash()
    if phase in ("build", "all"):
        check_structure(root, pX, "build")
        check_data_channel(root, pX)
        check_animation_data_sourcing(root, pX, "build")
        check_content_plates(root, pX, "build")
        check_animation_depth(root, pX, "build")
        check_syntax(root, pX, "build")
        if in_import_mode(root, pX, "build"):
            check_import_provenance(root, pX, "build")
    if phase in ("delivery", "all"):
        check_structure(root, pX, "delivery")
        check_animation_data_sourcing(root, pX, "delivery")
        check_content_plates(root, pX, "delivery")
        check_animation_depth(root, pX, "delivery")
        check_syntax(root, pX, "delivery")
        if in_import_mode(root, pX, "delivery"):
            check_import_provenance(root, pX, "delivery")


def run_selftest():
    """故障注入 + 幂等自测：构造临时 R，验证 finalize 事务性/可重入/无残缺。"""
    import importlib.util
    spec = importlib.util.spec_from_file_location("scaffold", os.path.join(script_dir(), "scaffold.py"))
    sc = importlib.util.module_from_spec(spec); spec.loader.exec_module(sc)

    tmp = tempfile.mkdtemp(prefix="cf_selftest_")
    R = os.path.join(tmp, "runtimes", "agentX", "sess1")
    try:
        # init
        sc.cmd_init(_args(R, "p9"))
        bd = sc.build_dir(R, "p9")
        # 只写 animation（故意缺 replay）后 finalize 应中止
        open(os.path.join(bd, "animation", "x.txt"), "w").close()
        try:
            sc.cmd_finalize(_args(R, "p9"))
            rec("缺文件夹时 finalize 中止", False, "未中止")
        except SystemExit as e:
            rec("缺文件夹时 finalize 中止", True, "SystemExit(%s)" % getattr(e, "code", "?"))
        # 补齐 replay 后 finalize 成功
        open(os.path.join(bd, "replay", "x.txt"), "w").close()
        sc.cmd_finalize(_args(R, "p9"))
        rec("补齐后 finalize 落盘", sc.delivery_complete(R, "p9"), "交付面两文件夹齐全")
        rec("finalize 后无 __build__ 残留", not os.path.isdir(bd))
        # 范围裁剪验证：交付树顶层只应有 animation / replay 与 _stage 中间物层
        dd0 = sc.dest_dir(R, "p9")
        top = sorted(d for d in os.listdir(dd0) if os.path.isdir(os.path.join(dd0, d)))
        rec("交付面仅 animation/replay(+_stage)", top == sorted(FOLDERS + ["_stage"]), str(top))
        # 幂等：再次 finalize（无 __build__）应判完整成功
        sc.cmd_finalize(_args(R, "p9"))
        rec("finalize 幂等(无 __build__)", sc.delivery_complete(R, "p9"))
        # 事务性故障注入：构造半成品交付树 + 新 __build__，commit 中途失败应回滚
        # 模拟：删掉交付树一个文件夹，制造不完整；再 finalize 应恢复（回滚到备份）
        dd = sc.dest_dir(R, "p9")
        shutil.rmtree(os.path.join(dd, "replay"), ignore_errors=True)
        sc.cmd_init(_args(R, "p9"))  # 重建被上轮删除的 __build__ 骨架
        bd = sc.build_dir(R, "p9")
        for f in FOLDERS:
            open(os.path.join(bd, f, "y.txt"), "w").close()
        # 强制 _atomic_commit 抛错
        real = sc.os.replace
        calls = {"n": 0}

        def boom(src, dst):
            calls["n"] += 1
            if calls["n"] == 2:  # 第二次 os.replace（staging→dest）时失败
                raise OSError("injected fault")
            return real(src, dst)
        sc.os.replace = boom
        try:
            sc.cmd_finalize(_args(R, "p9"))
            rec("commit 故障注入回滚", False, "未触发回滚")
        except SystemExit:
            rec("commit 故障注入回滚", True, "已回滚且 __build__ 保留")
        finally:
            sc.os.replace = real
        rec("故障注入后 __build__ 保留可重试", os.path.isdir(bd))
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def _args(root, pX):
    class A:
        pass
    a = A(); a.root = root; a.pX = pX; a.dest = None; a.no_git = False; a.message = None; a.date = "x"
    return a


# --------------------------------------------------------------------------- #
def report_selfcheck(root, pX, phase):
    """§10.6：把 selfcheck.json（源自 spec.md 的自检清单）结构化呈现，作为审核门（§7.7）的输入。
    auto=true 项由上方 verify.py 自动校验覆盖；auto=false/semi 项须人工 / 二次校验 agent 在 finalize 前 sign-off。
    本函数不重复执行校验，只建立「清单 → 校验归属」的映射，使审核门可逐项勾稽。"""
    sp = os.path.join(knowledge_refs(), "selfcheck.json")
    if not os.path.isfile(sp):
        rec("自检清单存在(selfcheck.json)", False, "缺少 %s" % sp)
        return
    try:
        spec = json.load(open(sp, encoding="utf-8"))
    except Exception as e:
        rec("自检清单可解析", False, str(e))
        return
    rec("自检清单可解析", True)

    groups = dict(spec.get("folders", {}))
    groups["cross"] = spec.get("cross", [])
    # 裁剪后 guide / result 不再产出，其自检项随之下线；code 虽降级为中间物层，
    # 仍是数字溯源凭证，审核门继续保留该组（顺序上排在交付面之后）。
    order = [f for f in FOLDERS if f in groups] + [f for f in STAGE_ONLY if f in groups] + ["cross"]

    auto_n, manual_n = 0, 0
    print("\n=== 自检清单（selfcheck.json · 源自 spec.md，审核门勾稽用）===")
    for g in order:
        items = groups.get(g, [])
        if not items:
            continue
        auto_items = [it for it in items if it.get("auto") is True]
        manual_items = [it for it in items if it.get("auto") is not True]
        auto_n += len(auto_items)
        manual_n += len(manual_items)
        label = g + ("（中间物层）" if g in STAGE_ONLY else "")
        print("\n[%s] 自动校验项（verify.py 已覆盖，上方 pass/fail 即结果）" % label)
        for it in auto_items:
            print("  ✓ %-8s %s  (tool: %s)" % (it["id"], it["check"], it.get("tool", "-")))
        if manual_items:
            print("  [%s] 审核门·人工/二次校验项（finalize 前须 sign-off）" % label)
            for it in manual_items:
                tag = "semi" if it.get("auto") == "semi" else "manual"
                print("  • %-8s [%s] %s  (tool: %s)" % (it["id"], tag, it["check"], it.get("tool", "-")))

    print("\n=== 自检清单汇总：自动 %d 项 / 审核门 %d 项 ===" % (auto_n, manual_n))
    print("  · 自动项已由 verify.py 校验，verify 退出码 0 即全部通过（finalize 前置条件之一）。")
    print("  · 审核门项须人工 / 二次校验 agent 在 §7.7 审核门 sign-off，未通过不得 finalize / publish。")


def main():
    ap = argparse.ArgumentParser(description="case-fivefolders 验收校验")
    ap.add_argument("--root", default=None)
    ap.add_argument("--pX", default=None)
    ap.add_argument("--phase", default="all", choices=["build", "delivery", "all"])
    ap.add_argument("--selftest", action="store_true")
    ap.add_argument("--selfcheck", action="store_true", help="打印 selfcheck.json 结构化自检清单（审核门勾稽用）")
    args = ap.parse_args()

    if args.selftest:
        run_selftest()
    else:
        if not args.root or not args.pX:
            sys.exit("✗ 需 --root 与 --pX（或加 --selftest / --selfcheck）。")
        env = os.environ.get("CF_ROOT")
        root = os.path.abspath(args.root.replace("\\", "/")) if args.root else (os.path.abspath(env) if env else sys.exit("✗ 需 --root"))
        run_verify(root, args.pX, args.phase)
        if args.selfcheck:
            report_selfcheck(root, args.pX, args.phase)

    failed = [n for n, ok, _ in RESULTS if not ok]
    print("\n=== 验收汇总：%d 项，失败 %d ===" % (len(RESULTS), len(failed)))
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
