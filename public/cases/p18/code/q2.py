"""问题二：不指定 / 指定镜面图案时，双有意义设计的可行性与构造。

A. 不指定镜面图案：取镜面图为一个圆盘（“满月”），其反演纸面图是一片
   “月牙”；两者都是可辨识的有意义图形，且无需彼此关联。
B. 指定镜面图案（图 4 猫）：在镜面图案占用的纸面区域之外，A4 上仍有大量
   自由区域，可放入独立的有意义内容（“反射的艺术”文字），且不改变镜面图。
   同时给出“占用区内纸面图案被唯一确定”的不可任意叠加证明口径。
"""

from __future__ import annotations

import csv
import json
import math

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

import case_config as cfg
import common as cm
from q1 import GEO, PPMM, THETA_HALF, Z0, make_print_sheet, reprojection


def descriptors(mask: np.ndarray):
    """连通域数、孔数和面积（像素）。mask: bool, True 为前景。"""
    m = (mask.astype(np.uint8) * 255)
    n, _, _, _ = cv2.connectedComponentsWithStats(m, connectivity=8)
    comps = int(n - 1)
    hierarchy = cv2.findContours(m, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_SIMPLE)[1]
    # RETR_CCOMP: hierarchy[0][i][3] >= 0 表示该轮廓是某个外轮廓的孔
    holes = int(np.sum(hierarchy[0][:, 3] >= 0)) if hierarchy is not None else 0
    return {"components": comps, "holes": holes, "area_px": int(mask.sum())}


def part_a():
    """满月 -> 月牙。"""
    size = 400
    moon = Image.new("RGB", (size, size), (250, 250, 246))
    d = ImageDraw.Draw(moon)
    d.ellipse([40, 40, 360, 360], fill=(24, 58, 72))
    patch = cm.MirrorPatch(0.0, 0.50, 20.0, 60.0, 1.0)  # 弧宽 40mm，高 40mm
    paper, meta = cm.warp_mirror_to_paper(moon, patch, GEO, ppmm=PPMM)
    paper.save(cfg.RESULT_DIR / "q2_moon_paper.png")
    make_print_sheet(paper, patch, "Q2-A 满月→月牙").save(cfg.RESULT_DIR / "q2_moon_print.png")
    back, rmse, psnr = reprojection(paper, moon, patch, GEO)
    back.save(cfg.RESULT_DIR / "q2_moon_reproject.png")

    mirror_mask = np.asarray(moon.convert("L")) < 128
    paper_rgb = np.asarray(paper.convert("RGB"))
    paper_mask = (np.max(paper_rgb, axis=2) - np.min(paper_rgb, axis=2) > 20) & \
                 (np.asarray(paper.getchannel("A")) > 0) & (paper_rgb[..., 0] < 180)

    row = {
        "case": "A_不指定镜面图案",
        "mirror_meaning": "圆盘（满月）",
        "paper_meaning": "月牙形弧带",
        "mirror_px": f"{size}x{size}",
        "mirror_arc_mm": round(GEO.R * 2 * patch.theta_half, 2),
        "mirror_height_mm": round(patch.z1 - patch.z0, 2),
        "mirror_components": descriptors(mirror_mask)["components"],
        "mirror_holes": descriptors(mirror_mask)["holes"],
        "paper_connected_regions": descriptors(paper_mask)["components"],
        "paper_holes": descriptors(paper_mask)["holes"],
        "paper_coverage_mm2": round(meta["paper_area_mm2"], 2),
        "reproject_rmse_0_255": round(rmse, 3),
        "reproject_psnr_db": round(psnr, 3),
        "paper_file": "代码/output/q2_moon_paper.png",
    }
    return row, {"mirror": descriptors(mirror_mask), "paper": descriptors(paper_mask),
                 "reprojection": {"rmse": rmse, "psnr": psnr}}


def part_b():
    """指定图 4 镜面图案时，在自由纸面区加独立文字。"""
    img = Image.open(cfg.attachment_path("图4.png")).convert("RGB")
    aspect = img.width / img.height
    z1 = Z0 + 2.0 * R_for_cat() * THETA_HALF / aspect
    patch = cm.MirrorPatch(0.0, THETA_HALF, Z0, z1, aspect)
    paper, meta = cm.warp_mirror_to_paper(img, patch, GEO, ppmm=PPMM)
    W, Hpx = paper.size

    # 纸面坐标 -> 像素坐标，圈定左上角自由区（远离柱底圆与镜面图案）
    def px(xmm, ymm):
        return int(round(xmm * PPMM)), int(round((cm.A4_H_MM - ymm) * PPMM))

    x0, y0 = px(10.0, 195.0)
    font_path = "C:/Windows/Fonts/simhei.ttf"
    font = ImageFont.truetype(font_path, 34)
    text = "反射的艺术"
    draw = ImageDraw.Draw(paper)
    draw.text((x0, y0), text, font=font, fill=(11, 46, 54))

    # 文字像素是否落入镜面图案占用区？逐像素反演核对
    box = draw.textbbox((x0, y0), text, font=font)
    ys = np.arange(max(0, box[1]), min(Hpx, box[3]))
    xs = np.arange(max(0, box[0]), min(W, box[2]))
    gx, gy = np.meshgrid(xs, ys)
    xmm = (gx.ravel() + 0.5) / PPMM
    ymm = cm.A4_H_MM - (gy.ravel() + 0.5) / PPMM
    th, z, valid = cm.paper_to_mirror(np.column_stack([xmm, ymm]), GEO)
    in_patch = valid & (np.abs(th) <= patch.theta_half) & (z >= patch.z0) & (z <= patch.z1)

    paper.save(cfg.RESULT_DIR / "q2_cat_paper_with_text.png")
    back, rmse, psnr = reprojection(paper, img, patch, GEO)
    back.save(cfg.RESULT_DIR / "q2_cat_mirror_from_paper.png")
    base = cm.warp_mirror_to_paper(img, patch, GEO, ppmm=PPMM)[0]
    _, rmse_base, psnr_base = reprojection(base, img, patch, GEO)

    free_area = cm.A4_W_MM * cm.A4_H_MM - meta["paper_area_mm2"] - math.pi * GEO.R ** 2
    row = {
        "case": "B_指定镜面图案",
        "mirror_meaning": "图4 卡通猫",
        "paper_extra_meaning": "自由区文字：反射的艺术",
        "mirror_patch_arc_mm": round(GEO.R * 2 * THETA_HALF, 2),
        "mirror_patch_height_mm": round(patch.z1 - patch.z0, 2),
        "paper_occupied_mm2": round(meta["paper_area_mm2"], 2),
        "cylinder_base_mm2": round(math.pi * GEO.R ** 2, 2),
        "free_paper_mm2": round(free_area, 2),
        "free_paper_ratio": round(free_area / (cm.A4_W_MM * cm.A4_H_MM), 4),
        "text_pixels_checked": int(len(xmm)),
        "text_pixels_inside_patch": int(in_patch.sum()),
        "mirror_rmse_before": round(rmse_base, 3),
        "mirror_rmse_after": round(rmse, 3),
        "mirror_psnr_before": round(psnr_base, 3),
        "mirror_psnr_after": round(psnr, 3),
        "paper_file": "代码/output/q2_cat_paper_with_text.png",
    }
    return row, {"free_area_mm2": free_area, "text_inside_patch": int(in_patch.sum()),
                 "reprojection": {"rmse_before": rmse_base, "rmse_after": rmse,
                                  "psnr_before": psnr_base, "psnr_after": psnr}}


def R_for_cat():
    return GEO.R


def main():
    cfg.prepare_outputs()
    r1, d1 = part_a()
    r2, d2 = part_b()
    fields = list(dict.fromkeys([*r1.keys(), *r2.keys()]))
    with open(cfg.RESULT_DIR / "result2.csv", "w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, fieldnames=fields)
        w.writeheader()
        w.writerow(r1)
        w.writerow(r2)
    return [r1, r2], {"A": d1, "B": d2}


if __name__ == "__main__":
    rows, details = main()
    print(json.dumps(rows, ensure_ascii=False, indent=2))
