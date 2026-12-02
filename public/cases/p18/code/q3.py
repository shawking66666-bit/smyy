"""问题三：任意指定两幅“有意义”图案时的可行条件。

F: Ω -> 镜面承载区是可见区域内的同胚（雅可比不变号且逆映射唯一），因此它
保持前景的连通分支数与孔数。若两幅二值/线稿图的拓扑不变量不同，则不存在
任何几何参数与艺术加工（在不改变笔划连通关系的前提下）使二者同时精确成立。
本问用图 3、图 4 的阈值图给出反例，并给出一个拓扑相容的构造例。
"""

from __future__ import annotations

import csv
import json

import cv2
import numpy as np
from PIL import Image, ImageDraw

import case_config as cfg
import common as cm
from q1 import GEO, PPMM, THETA_HALF, Z0
from q2 import descriptors


def threshold_table(img_path, name):
    gray = np.asarray(Image.open(img_path).convert("L"))
    otsu, _ = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    rows = []
    for t in [64, 128, 192, int(otsu)]:
        mask = gray < t
        d = descriptors(mask)
        rows.append({"image": name, "threshold": t, **d})
    return rows


def cat_patch():
    img = Image.open(cfg.attachment_path("图4.png")).convert("RGB")
    aspect = img.width / img.height
    z1 = Z0 + 2.0 * GEO.R * THETA_HALF / aspect
    return img, cm.MirrorPatch(0.0, THETA_HALF, Z0, z1, aspect)


def domain_mask(patch, ppmm=2):
    W, H = int(cm.A4_W_MM * ppmm), int(cm.A4_H_MM * ppmm)
    xs = (np.arange(W) + 0.5) / ppmm
    ys = cm.A4_H_MM - (np.arange(H) + 0.5) / ppmm
    gx, gy = np.meshgrid(xs, ys)
    th, z, valid = cm.paper_to_mirror(np.column_stack([gx.ravel(), gy.ravel()]), GEO)
    inside = valid & (np.abs(th) <= patch.theta_half) & (z >= patch.z0) & (z <= patch.z1)
    return inside.reshape(H, W), ppmm


def forward_warp(paper: Image.Image, patch: cm.MirrorPatch, size=(897, 489)):
    """纸面图案 -> 镜面展开图（正向采样，与反演链独立）。"""
    n_w, n_h = size
    th = np.linspace(patch.theta_half, -patch.theta_half, n_w)
    zz = np.linspace(patch.z1, patch.z0, n_h)
    TH, ZZ = np.meshgrid(th, zz)
    P = cm.mirror_to_paper(TH.ravel(), ZZ.ravel(), GEO)
    W, H = paper.size
    map_x = (P[:, 0] * (W / cm.A4_W_MM)).reshape(n_h, n_w).astype(np.float32)
    map_y = ((cm.A4_H_MM - P[:, 1]) * (H / cm.A4_H_MM)).reshape(n_h, n_w).astype(np.float32)
    arr = np.asarray(paper.convert("RGB"))
    out = cv2.remap(arr, map_x, map_y, interpolation=cv2.INTER_LINEAR,
                    borderMode=cv2.BORDER_CONSTANT, borderValue=(255, 255, 255))
    return Image.fromarray(out)


def main():
    cfg.prepare_outputs()
    cat_img, patch = cat_patch()
    rows = threshold_table(cfg.attachment_path("图3.png"), "图3")
    rows += threshold_table(cfg.attachment_path("图4.png"), "图4")

    # 反例：镜面=猫的暗线稿（Otsu），纸面=两个分开的圆盘（有意义的“双环”）
    gray = np.asarray(cat_img.convert("L"))
    t, _ = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    cat_mask = gray < t
    dc = descriptors(cat_mask)

    inv_paper = Image.new("RGB", (int(cm.A4_W_MM * PPMM), int(cm.A4_H_MM * PPMM)), "white")
    d = ImageDraw.Draw(inv_paper)
    rpx = int(6.0 * PPMM)
    for (cx, cy) in [(140.0, 82.0), (140.0, 128.0)]:
        x, y = cx * PPMM, (cm.A4_H_MM - cy) * PPMM
        d.ellipse([x - rpx, y - rpx, x + rpx, y + rpx], fill=(20, 60, 75))
    inv_paper.save(cfg.RESULT_DIR / "q3_incompatible_paper.png")
    dp = descriptors(np.asarray(inv_paper.convert("L")) < 128)

    # 相容构造：把两个圆盘放进镜面映射的定义域，正向映射后的镜面图保持双分支
    mask, ppm = domain_mask(patch, ppmm=2)
    er = cv2.erode((mask.astype(np.uint8) * 255), np.ones((9, 9), np.uint8)) > 0
    ys, xs = np.nonzero(er)
    if len(xs) < 2:
        raise RuntimeError("定义域内找不到足够的相容构造位置")
    # 取定义域内竖直距离最远的两点，保证两个圆不粘连
    y0, y1 = int(np.percentile(ys, 12)), int(np.percentile(ys, 88))
    x0 = float(np.median(xs[(ys >= y0 - 3) & (ys <= y0 + 3)])) if np.any((ys >= y0 - 3) & (ys <= y0 + 3)) else float(np.median(xs))
    x1 = float(np.median(xs[(ys >= y1 - 3) & (ys <= y1 + 3)])) if np.any((ys >= y1 - 3) & (ys <= y1 + 3)) else float(np.median(xs))
    centers = [(x0 / ppm, cm.A4_H_MM - y0 / ppm), (x1 / ppm, cm.A4_H_MM - y1 / ppm)]
    comp_paper = Image.new("RGB", (int(cm.A4_W_MM * PPMM), int(cm.A4_H_MM * PPMM)), "white")
    dcv = ImageDraw.Draw(comp_paper)
    rp = int(4.0 * PPMM)
    for (cx, cy) in centers:
        x, y = cx * PPMM, (cm.A4_H_MM - cy) * PPMM
        dcv.ellipse([x - rp, y - rp, x + rp, y + rp], fill=(20, 60, 75))
    comp_paper.save(cfg.RESULT_DIR / "q3_compatible_paper.png")
    comp_mirror = forward_warp(comp_paper, patch, size=(897, 489))
    comp_mirror.save(cfg.RESULT_DIR / "q3_compatible_mirror.png")
    dcp = descriptors(np.asarray(comp_paper.convert("L")) < 128)
    dcm = descriptors(np.asarray(comp_mirror.convert("L")) < 128)

    summary = [
        {"pair": "反例：镜面图4猫 vs 纸面双圆",
         "mirror_components": dc["components"], "mirror_holes": dc["holes"],
         "paper_components": dp["components"], "paper_holes": dp["holes"],
         "compatible": bool(dc["components"] == dp["components"] and dc["holes"] == dp["holes"])},
        {"pair": "构造例：定义域内双圆 vs 其镜面像",
         "mirror_components": dcm["components"], "mirror_holes": dcm["holes"],
         "paper_components": dcp["components"], "paper_holes": dcp["holes"],
         "compatible": bool(dcm["components"] == dcp["components"] and dcm["holes"] == dcp["holes"])},
    ]
    with open(cfg.RESULT_DIR / "result3.csv", "w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, fieldnames=["image", "threshold", "components", "holes", "area_px"])
        w.writeheader()
        w.writerows(rows)
    return {
        "threshold_table": rows,
        "counterexample": {"mirror": dc, "paper": dp},
        "compatible": {"mirror": dcm, "paper": dcp, "centers_mm": centers},
        "summary": summary,
    }


if __name__ == "__main__":
    print(json.dumps(main(), ensure_ascii=False, indent=2))
