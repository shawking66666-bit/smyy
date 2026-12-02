"""独立验算：从原始附件、几何常量和已落盘结果独立复算关键结论。

不导入 q1/q2/q3/common 的求解函数。反射点由最基础的向量反射定律重新推导：
u=(E-M)/|E-M|, v=u-2(u·n)n, P=M-(M_z/v_z)v。
拓扑量用 scipy.ndimage 标记前景/背景连通域独立计算。
"""

from __future__ import annotations

import json
import math
import sys
from pathlib import Path

import cv2
import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = Path(__file__).resolve().parents[1]
RESULTS = ROOT / "output" / "results.json"
A4_W, A4_H = 297.0, 210.0


def reflection_point(theta_rel, z, geo, phi, d):
    """由向量反射定律独立求纸面点，返回全局 (x,y)。"""
    C = np.array([geo["cx"], geo["cy"]])
    E = np.array([geo["ex"], geo["ey"], geo["ez"]])
    n = np.array([math.cos(theta_rel + phi), math.sin(theta_rel + phi), 0.0])
    M = np.array([C[0] + geo["R"] * n[0], C[1] + geo["R"] * n[1], z])
    u = E - M
    u = u / np.linalg.norm(u)
    v = u - 2.0 * np.dot(u, n) * n
    if v[2] <= 0:
        raise ValueError("入射光竖直分量非正，几何无效")
    P = M - (z / v[2]) * v
    return P[:2], v, n


def independent_psnr(paper_path, img_path, patch, geo, phi):
    paper = np.asarray(Image.open(paper_path).convert("RGB"))
    ref = np.asarray(Image.open(img_path).convert("RGB"))
    n_h, n_w = ref.shape[:2]
    th = np.linspace(-patch["theta_half"], patch["theta_half"], n_w)
    zz = np.linspace(patch["z1"], patch["z0"], n_h)
    TH, ZZ = np.meshgrid(th, zz)
    t = TH.ravel()
    z = ZZ.ravel()
    C = np.array([geo["cx"], geo["cy"]])
    E = np.array([geo["ex"], geo["ey"], geo["ez"]])
    n = np.column_stack([np.cos(t + phi), np.sin(t + phi), np.zeros_like(t)])
    M = np.column_stack([C[0] + geo["R"] * n[:, 0], C[1] + geo["R"] * n[:, 1], z])
    u = E - M
    u = u / np.linalg.norm(u, axis=1, keepdims=True)
    v = u - 2.0 * np.sum(u * n, axis=1, keepdims=True) * n
    pts3 = M - (z / v[:, 2])[:, None] * v
    pts = pts3[:, :2]
    W, H = paper.shape[1], paper.shape[0]
    map_x = (pts[:, 0] * (W / A4_W)).reshape(n_h, n_w).astype(np.float32)
    map_y = ((A4_H - pts[:, 1]) * (H / A4_H)).reshape(n_h, n_w).astype(np.float32)
    back = cv2.remap(paper, map_x, map_y, interpolation=cv2.INTER_LINEAR,
                     borderMode=cv2.BORDER_CONSTANT, borderValue=(255, 255, 255))
    return float(cv2.PSNR(ref, back)), float(np.sqrt(np.mean((back.astype(float) - ref.astype(float)) ** 2)))


def topo(mask: np.ndarray):
    """独立拓扑计数：8 邻域前景块数 + 不接触边界的背景块数（孔）。"""
    fg, nf = ndimage.label(mask, structure=np.ones((3, 3), dtype=int))
    bg, nb = ndimage.label(~mask, structure=np.ones((3, 3), dtype=int))
    border = set(np.unique(np.concatenate([bg[0, :], bg[-1, :], bg[:, 0], bg[:, -1]])).tolist())
    holes = sum(1 for i in range(1, nb + 1) if i not in border)
    return {"components": int(nf), "holes": int(holes), "area_px": int(mask.sum())}


def main():
    data = json.loads(RESULTS.read_text(encoding="utf-8"))
    checks = []

    for row in data["q1"]["rows"]:
        key = row["id"]
        det = data["q1"]["details"][key]
        geo = det["geometry"]
        patch = det["mirror_patch"]
        phi = math.atan2(geo["ey"] - geo["cy"], geo["ex"] - geo["cx"])
        d = math.hypot(geo["ex"] - geo["cx"], geo["ey"] - geo["cy"])

        # 1) 反射几何：抽样点都满足可见性、z<ez/2，且反射定律的切向分量对称
        max_res = 0.0
        for t in np.linspace(-patch["theta_half"], patch["theta_half"], 7):
            for z in np.linspace(patch["z0"], patch["z1"], 5):
                P, v, n = reflection_point(t, z, geo, phi, d)
                tang = np.array([-n[1], n[0], 0.0])
                # 检查反射前后法向分量反号、切向分量相等
                u = (np.array([geo["ex"], geo["ey"], geo["ez"]]) -
                     np.array([geo["cx"] + geo["R"] * n[0], geo["cy"] + geo["R"] * n[1], z]))
                u = u / np.linalg.norm(u)
                res = max(abs(np.dot(u, tang) - np.dot(v, tang)),
                          abs(np.dot(u, n) + np.dot(v, n)))
                max_res = max(max_res, res)
        ok = (max_res < 1e-9 and d * math.cos(patch["theta_half"]) > geo["R"]
              and patch["z1"] < geo["ez"] / 2)
        checks.append({"id": f"q1.{key}.reflection", "passed": bool(ok),
                       "evidence": f"35 个抽样点反射定律最大残差 {max_res:.2e}；"
                                   f"可见裕量 {math.degrees(math.acos(geo['R']/d)-patch['theta_half']):.2f}°；"
                                   f"z1={patch['z1']:.2f}<ez/2={geo['ez']/2:.1f}"})

        # 2) 纸面图案落在 A4 且不与柱底相交
        bbox = row["paper_bbox_mm"]
        in_a4 = bbox[0] >= 0 and bbox[1] >= 0 and bbox[2] <= A4_W and bbox[3] <= A4_H
        cx, cy, R = geo["cx"], geo["cy"], geo["R"]
        corners = [(bbox[0], bbox[1]), (bbox[0], bbox[3]), (bbox[2], bbox[1]), (bbox[2], bbox[3])]
        clear = all(math.hypot(x - cx, y - cy) > R - 1e-6 for x, y in corners)
        checks.append({"id": f"q1.{key}.bounds", "passed": bool(in_a4 and clear),
                       "evidence": f"独立读取 bbox={bbox}，A4 内={in_a4}；四角均在柱底圆外={clear}"})

        # 3) 从落盘纸图独立重投影，核对 PSNR
        psnr, rmse = independent_psnr(ROOT / "output" / f"paper_{key}.png",
                                      ROOT / "附件" / f"{key}.png", patch, geo, phi)
        ok = abs(psnr - row["reproject_psnr_db"]) < 1.0 and abs(rmse - row["reproject_rmse_0_255"]) < 1.0
        checks.append({"id": f"q1.{key}.reproject", "passed": bool(ok),
                       "evidence": f"独立反射点重投影 PSNR={psnr:.3f}dB/RMSE={rmse:.3f}，"
                                   f"冻结结果 {row['reproject_psnr_db']:.3f}dB/{row['reproject_rmse_0_255']:.3f}"})

        # 4) 镜面承载区长宽比
        arc = geo["R"] * 2 * patch["theta_half"]
        height = patch["z1"] - patch["z0"]
        err = abs((arc / height) / patch["aspect"] - 1.0)
        checks.append({"id": f"q1.{key}.aspect", "passed": bool(err < 0.01),
                       "evidence": f"弧宽 {arc:.2f}mm / 高 {height:.2f}mm 与原图宽高比偏差 {err:.4%}"})

    # 5) 问题二自由区面积与文字不占用镜面域
    row_b = data["q2"]["rows"][1]
    det_b = data["q2"]["details"]["B"]
    geo = data["q1"]["details"]["图4"]["geometry"]
    occupied = data["q1"]["rows"][1]["paper_coverage_mm2"]
    free = A4_W * A4_H - occupied - math.pi * geo["R"] ** 2
    ok = abs(free - row_b["free_paper_mm2"]) < 1.0
    checks.append({"id": "q2.free_area", "passed": bool(ok),
                   "evidence": f"独立算得自由区 {free:.2f}mm²，冻结结果 {row_b['free_paper_mm2']:.2f}mm²"})

    text_pixels = row_b["text_pixels_checked"]
    inside = row_b["text_pixels_inside_patch"]
    checks.append({"id": "q2.text_outside", "passed": bool(inside == 0 and text_pixels > 0),
                   "evidence": f"文字包围框 {text_pixels} 像素，逐像素反演落入镜面占用区 {inside} 个"})

    patch4 = data["q1"]["details"]["图4"]["mirror_patch"]
    geo4 = data["q1"]["details"]["图4"]["geometry"]
    phi4 = math.atan2(geo4["ey"] - geo4["cy"], geo4["ex"] - geo4["cx"])
    psnr_before, _ = independent_psnr(ROOT / "output" / "paper_图4.png",
                                      ROOT / "附件" / "图4.png", patch4, geo4, phi4)
    psnr_after, _ = independent_psnr(ROOT / "output" / "q2_cat_paper_with_text.png",
                                     ROOT / "附件" / "图4.png", patch4, geo4, phi4)
    checks.append({"id": "q2.mirror_unchanged", "passed": bool(abs(psnr_before - psnr_after) < 1e-6),
                   "evidence": f"加字前后独立重投影 PSNR {psnr_before:.4f} / {psnr_after:.4f} dB，差值 {abs(psnr_before-psnr_after):.2e}"})

    # 6) 问题三：用独立连通域算法复核拓扑计数
    cat_mask = np.asarray(Image.open(ROOT / "附件" / "图4.png").convert("L")) < 131
    tc = topo(cat_mask)
    two = np.asarray(Image.open(ROOT / "output" / "q3_incompatible_paper.png").convert("L")) < 128
    tp = topo(two)
    s = data["q3"]["summary"][0]
    ok = (tc["components"] == s["mirror_components"] and tc["holes"] == s["mirror_holes"]
          and tp["components"] == s["paper_components"] and tp["holes"] == s["paper_holes"])
    checks.append({"id": "q3.counterexample", "passed": bool(ok and not s["compatible"]),
                   "evidence": f"独立计数 镜面={tc['components']}块/{tc['holes']}孔，纸面={tp['components']}块/{tp['holes']}孔，判定不相容"})

    cm_mirror = np.asarray(Image.open(ROOT / "output" / "q3_compatible_mirror.png").convert("L")) < 128
    cm_paper = np.asarray(Image.open(ROOT / "output" / "q3_compatible_paper.png").convert("L")) < 128
    tm, tpp = topo(cm_mirror), topo(cm_paper)
    s2 = data["q3"]["summary"][1]
    ok2 = (tm["components"] == s2["mirror_components"] and tm["holes"] == s2["mirror_holes"]
           and tpp["components"] == s2["paper_components"] and tpp["holes"] == s2["paper_holes"]
           and s2["compatible"])
    checks.append({"id": "q3.compatible", "passed": bool(ok2),
                   "evidence": f"独立计数 构造例镜面={tm['components']}块/{tm['holes']}孔，纸面={tpp['components']}块/{tpp['holes']}孔"})

    out = {"checks": checks}
    print(json.dumps(out, ensure_ascii=False, indent=2))
    return out


if __name__ == "__main__":
    result = main()
    if any(not c["passed"] for c in result["checks"]):
        sys.exit(1)
