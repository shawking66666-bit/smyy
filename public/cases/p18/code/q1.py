"""问题一：给定镜面参考图，反演纸面图案与圆柱镜参数。

对图 3（蒙娜丽莎）与图 4（卡通猫）各给出一套完整设计方案：圆柱半径/高度、
圆心与观察者位置、镜面承载区域、反演出的 A4 纸面图案，并用正向重投影核对。
"""

from __future__ import annotations

import json
import math

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

import case_config as cfg
import common as cm

# 两套设计共用同一根圆柱与同一观察位置，便于实际制作时只换纸。
CX, CY = 95.0, 105.0          # 圆柱底面圆心在 A4 上的坐标(mm)，纸左下为原点
R, H = 40.0, 120.0            # 圆柱半径、高(mm)
EX, EY, EZ = CX + 300.0, CY, 600.0   # 眼睛位置(mm)
THETA_HALF = 0.70             # 镜面图承载角半宽(rad)
Z0 = 20.0                     # 镜面图下沿离纸面高度(mm)，避开柱底遮挡
PPMM = 8.0                    # 纸面光栅分辨率(像素/mm)

GEO = cm.Geometry("设计A", CX, CY, R, H, EX, EY, EZ)


def designs():
    imgs = {
        "图3": cfg.attachment_path("图3.png"),
        "图4": cfg.attachment_path("图4.png"),
    }
    out = []
    for key, path in imgs.items():
        img = Image.open(path).convert("RGB")
        aspect = img.width / img.height
        z1 = Z0 + 2.0 * R * THETA_HALF / aspect
        if z1 >= H - 5:
            raise ValueError(f"{key}: 镜面图上沿 {z1:.1f} 超过可用柱高")
        patch = cm.MirrorPatch(0.0, THETA_HALF, Z0, z1, aspect)
        out.append((key, img, patch))
    return out


def make_print_sheet(paper_rgba: Image.Image, patch: cm.MirrorPatch, label: str) -> Image.Image:
    """把反演图案叠到 A4 白底上，并标注柱底圆、观察方向和比例。"""
    W, Hpx = paper_rgba.size
    ppmm = W / cm.A4_W_MM
    sheet = Image.new("RGB", (W, Hpx), (255, 255, 255))
    sheet.paste(paper_rgba, (0, 0), paper_rgba)
    d = ImageDraw.Draw(sheet)
    # 柱底圆投影
    cxp, cyp = CX * ppmm, (cm.A4_H_MM - CY) * ppmm
    rp = R * ppmm
    d.ellipse([cxp - rp, cyp - rp, cxp + rp, cyp + rp],
              outline=(20, 120, 120), width=3)
    d.line([(cxp, cyp), (EX * ppmm, cyp)], fill=(20, 120, 120), width=2)
    d.text((cxp + 6, cyp - rp - 26), "圆柱底面 R=40mm", fill=(11, 46, 54))
    d.text((cxp + 6, cyp - rp - 12), "观察者方向 →", fill=(11, 46, 54))
    d.text((12, 12), f"A4 297×210 mm · {label} · 纸面图案", fill=(11, 46, 54))
    d.text((12, Hpx - 28), "将圆柱竖直放在圆环内，眼睛沿箭头方向观察", fill=(11, 46, 54))
    return sheet


def reprojection(paper_rgba: Image.Image, img: Image.Image, patch: cm.MirrorPatch, geo: cm.Geometry):
    """从已写盘的纸面图案正向重采样，还原镜面图并计算误差。"""
    n_w, n_h = img.width, img.height
    th = np.linspace(-patch.theta_half, patch.theta_half, n_w)
    zz = np.linspace(patch.z1, patch.z0, n_h)  # 图像行自上而下对应 z 由高到低
    TH, ZZ = np.meshgrid(th, zz)
    P = cm.mirror_to_paper(TH.ravel(), ZZ.ravel(), geo)
    W, Hpx = paper_rgba.size
    map_x = (P[:, 0] * (W / cm.A4_W_MM)).reshape(n_h, n_w).astype(np.float32)
    map_y = ((cm.A4_H_MM - P[:, 1]) * (Hpx / cm.A4_H_MM)).reshape(n_h, n_w).astype(np.float32)
    src = np.asarray(paper_rgba.convert("RGB"))
    back = cv2.remap(src, map_x, map_y, interpolation=cv2.INTER_LINEAR,
                     borderMode=cv2.BORDER_CONSTANT, borderValue=(255, 255, 255))
    ref = np.asarray(img.convert("RGB"))
    rmse = float(np.sqrt(np.mean((back.astype(float) - ref.astype(float)) ** 2)))
    psnr = float(cv2.PSNR(ref, back))
    return Image.fromarray(back), rmse, psnr


def main():
    cfg.prepare_outputs()
    out = cfg.RESULT_DIR
    rows = []
    details = {}
    for key, img, patch in designs():
        paper, meta = cm.warp_mirror_to_paper(img, patch, GEO, ppmm=PPMM)
        paper_path = out / f"paper_{key}.png"
        sheet_path = out / f"print_sheet_{key}.png"
        paper.save(paper_path)
        make_print_sheet(paper, patch, key).save(sheet_path)

        back, rmse, psnr = reprojection(paper, img, patch, GEO)
        back.save(out / f"reproject_{key}.png")

        bbox = cm.patch_bbox(patch, GEO, n=101)
        arc = GEO.R * 2 * patch.theta_half
        height = patch.z1 - patch.z0
        jac = np.abs(cm.jacobian_mirror_to_paper(
            np.linspace(-patch.theta_half, patch.theta_half, 101)[:, None],
            np.linspace(patch.z0, patch.z1, 101)[None, :], GEO))
        row = {
            "id": key,
            "image": f"附件/{key}.png",
            "image_px": f"{img.width}x{img.height}",
            "image_aspect": round(img.width / img.height, 6),
            "cylinder_R_mm": R,
            "cylinder_H_mm": H,
            "cylinder_center_mm": f"{CX},{CY}",
            "eye_mm": f"{EX},{EY},{EZ}",
            "theta_center_deg": 0.0,
            "theta_half_deg": round(math.degrees(THETA_HALF), 3),
            "z0_mm": Z0,
            "z1_mm": round(patch.z1, 3),
            "mirror_arc_mm": round(arc, 3),
            "mirror_height_mm": round(height, 3),
            "mirror_area_mm2": round(arc * height, 3),
            "aspect_error": round(abs((arc / height) / patch.aspect - 1.0), 6),
            "paper_bbox_mm": [round(bbox["x_min"], 2), round(bbox["y_min"], 2),
                              round(bbox["x_max"], 2), round(bbox["y_max"], 2)],
            "paper_coverage_mm2": round(meta["paper_area_mm2"], 3),
            "jacobian_min": round(float(jac.min()), 3),
            "jacobian_max": round(float(jac.max()), 3),
            "jacobian_mean_abs": round(float(jac.mean()), 3),
            "visibility_margin_deg": round(math.degrees(GEO.visible_theta_bound() - THETA_HALF), 3),
            "reproject_rmse_0_255": round(rmse, 4),
            "reproject_psnr_db": round(psnr, 3),
            "paper_file": f"代码/output/paper_{key}.png",
            "print_sheet": f"代码/output/print_sheet_{key}.png",
        }
        rows.append(row)
        details[key] = {
            "mirror_patch": {"theta_center": 0.0, "theta_half": THETA_HALF,
                             "z0": Z0, "z1": patch.z1, "aspect": patch.aspect},
            "geometry": {"cx": CX, "cy": CY, "R": R, "H": H,
                         "ex": EX, "ey": EY, "ez": EZ},
            "paper": meta,
            "bbox": bbox,
            "reprojection": {"rmse": rmse, "psnr": psnr},
        }

    with open(out / "result1.csv", "w", encoding="utf-8-sig", newline="") as f:
        import csv
        w = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
        w.writeheader()
        w.writerows(rows)
    return rows, details


if __name__ == "__main__":
    rows, details = main()
    print(json.dumps(rows, ensure_ascii=False, indent=2))
