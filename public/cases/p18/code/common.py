"""圆柱镜面反射的公共几何模型与光栅化工具。

坐标约定
--------
纸面为 z=0 的平面；圆柱竖直放置，底面圆心 C=(cx,cy,0)，半径 R，高 H。
观察者眼睛 E=(ex,ey,ez)。长度单位统一为毫米(mm)。

对镜面上一点 M(θ,z) = C + R*n(θ) + z*e_z，n=(cosθ,sinθ,0)，记
D = E_xy - C，d=|D|，phi=atan2(D_y,D_x)。把平面坐标旋到以 D 为 +x 轴，
则 D=(d,0)，可见条件为 A=(D·n)-R=d*cosθ-R>0。

反射定律在竖直柱面上使水平分量按法线镜像、竖直分量保持不变，得到纸面点

    P(θ,z) = C - k*D + [R(1-k) + 2k(D·n)] * n,   k = z/(ez-z).

该式是本案例所有分问共用的正映射；逆映射用一维二分求解 k，不调用正映射函数。
"""

from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np
from PIL import Image

# A4 幅面，单位 mm；纸面坐标原点取纸张左下角
A4_W_MM = 297.0
A4_H_MM = 210.0


@dataclass(frozen=True)
class Geometry:
    """一个具体设计的几何参数。角度均用弧度，长度用 mm。"""

    name: str
    cx: float
    cy: float
    R: float
    H: float
    ex: float
    ey: float
    ez: float

    @property
    def D(self) -> np.ndarray:
        return np.array([self.ex - self.cx, self.ey - self.cy], dtype=float)

    @property
    def d(self) -> float:
        return float(np.linalg.norm(self.D))

    @property
    def phi(self) -> float:
        return math.atan2(self.ey - self.cy, self.ex - self.cx)

    def visible_theta_bound(self) -> float:
        """可见半球对应的 |theta| 上界（相对观察者方向）。"""
        return math.acos(min(1.0, self.R / self.d))

    def to_canon(self, xy: np.ndarray) -> np.ndarray:
        """全局纸面坐标 -> 以 C 为原点、D 为 +x 轴的坐标。"""
        xy = np.asarray(xy, dtype=float)
        v = xy - np.array([self.cx, self.cy])
        c, s = math.cos(-self.phi), math.sin(-self.phi)
        return np.stack([c * v[..., 0] - s * v[..., 1],
                         s * v[..., 0] + c * v[..., 1]], axis=-1)

    def to_global(self, xy_c: np.ndarray) -> np.ndarray:
        """以 C 为原点、D 为 +x 轴的坐标 -> 全局纸面坐标。"""
        xy_c = np.asarray(xy_c, dtype=float)
        c, s = math.cos(self.phi), math.sin(self.phi)
        out = np.stack([c * xy_c[..., 0] - s * xy_c[..., 1],
                        s * xy_c[..., 0] + c * xy_c[..., 1]], axis=-1)
        return out + np.array([self.cx, self.cy])


def k_of_z(z, ez):
    z = np.asarray(z, dtype=float)
    return z / (ez - z)


def z_of_k(k, ez):
    k = np.asarray(k, dtype=float)
    return ez * k / (1.0 + k)


def mirror_to_paper(theta, z, geo: Geometry) -> np.ndarray:
    """镜面 (theta,z) -> 全局纸面坐标 (x,y)，theta 相对观察者方向。"""
    th = np.asarray(theta, dtype=float)
    zz = np.asarray(z, dtype=float)
    k = k_of_z(zz, geo.ez)
    n = np.stack([np.cos(th), np.sin(th)], axis=-1)
    dn = geo.d * np.cos(th)
    rho = geo.R * (1.0 - k) + 2.0 * k * dn
    p_c = -k[..., None] * np.array([geo.d, 0.0]) + rho[..., None] * n
    return geo.to_global(p_c)


def jacobian_mirror_to_paper(theta, z, geo: Geometry) -> np.ndarray:
    """映射的平面雅可比行列式；可见且 z<ez/2 时应恒为负（保向反转）。"""
    th = np.asarray(theta, dtype=float)
    zz = np.asarray(z, dtype=float)
    k = k_of_z(zz, geo.ez)
    kz = geo.ez / (geo.ez - zz) ** 2
    A = geo.d * np.cos(th) - geo.R
    dn_t = -geo.d * np.sin(th)
    rho = geo.R * (1.0 - k) + 2.0 * k * geo.d * np.cos(th)
    return -kz * (2.0 * k * dn_t ** 2 + rho * A)


def paper_to_mirror(xy_global, geo: Geometry, iterations: int = 48):
    """纸面点 -> 镜面 (theta,z)。用独立的标量方程二分，不调用正映射。

    把 P 旋到标准坐标 p，令 V(k)=p+(k*d,0)。由 P=C-k*D+rho*n 可得
    |V|=rho=R(1-k)+2k*d*(V_x/rho)，即 g(k)=|V|^2-R(1-k)|V|-2k*d*V_x=0。
    k=0 时纸面点在柱底圆外 g>0；k=1 时近处点 g<0，二分求根。
    """
    p = geo.to_canon(np.asarray(xy_global, dtype=float))
    px, py = p[..., 0], p[..., 1]
    d = geo.d
    lo = np.zeros_like(px)
    hi = np.ones_like(px)

    def g(k):
        vx = px + k * d
        r = np.hypot(vx, py)
        return r * r - geo.R * (1.0 - k) * r - 2.0 * k * d * vx

    for _ in range(iterations):
        mid = 0.5 * (lo + hi)
        positive = g(mid) > 0
        lo = np.where(positive, mid, lo)
        hi = np.where(positive, hi, mid)
    k = 0.5 * (lo + hi)
    vx = px + k * d
    r = np.hypot(vx, py)
    theta = np.arctan2(py, vx)
    z = z_of_k(k, geo.ez)
    # 数值有效域：根落在 (0,1)、解在可见半球、半径为正
    valid = (r > 1e-9) & (k > 1e-7) & (k < 1.0 - 1e-7) & (np.cos(theta) * d > geo.R)
    return theta, z, valid


@dataclass(frozen=True)
class MirrorPatch:
    """镜面上一块用于承载参考图的角度-高度矩形。角度相对观察者方向。"""

    theta_center: float
    theta_half: float
    z0: float
    z1: float
    aspect: float  # 参考图宽/高；用于核对 R*2*theta_half / (z1-z0)

    @property
    def arc_width(self) -> float:
        return 2.0 * self.theta_half  # 弧度

    def theta_grid(self, n: int) -> np.ndarray:
        return np.linspace(self.theta_center - self.theta_half,
                           self.theta_center + self.theta_half, n)

    def z_grid(self, n: int) -> np.ndarray:
        return np.linspace(self.z0, self.z1, n)


def warp_mirror_to_paper(image: Image.Image, patch: MirrorPatch, geo: Geometry,
                         ppmm: float = 4.0):
    """把镜面参考图按逆映射铺到 A4 纸面光栅上。

    返回 (paper_rgba, meta)。paper_rgba 的尺寸为 (A4_W*ppmm, A4_H*ppmm)，
    背景全透明；coverage 为镜面图实际覆盖的像素掩码。
    """
    import cv2

    W = int(round(A4_W_MM * ppmm))
    H = int(round(A4_H_MM * ppmm))
    xs = (np.arange(W, dtype=float) + 0.5) / ppmm
    ys = (A4_H_MM - (np.arange(H, dtype=float) + 0.5) / ppmm)
    gx, gy = np.meshgrid(xs, ys)
    xy = np.stack([gx.ravel(), gy.ravel()], axis=-1)

    theta, z, valid = paper_to_mirror(xy, geo)
    # 半像素级的边界容差，避免光栅化边缘因二分误差出现空洞
    eps_th = 0.002
    eps_z = 0.35
    in_patch = (np.abs(theta - patch.theta_center) <= patch.theta_half + eps_th) & \
               (z >= patch.z0 - eps_z) & (z <= patch.z1 + eps_z)
    mask2d = (valid & in_patch).reshape(H, W)

    tw = (theta - patch.theta_center + patch.theta_half) / (2.0 * patch.theta_half)
    tv = (z - patch.z0) / (patch.z1 - patch.z0)
    src_w = image.width - 1
    src_h = image.height - 1
    tw = np.clip(tw, 0.0, 1.0)
    tv = np.clip(tv, 0.0, 1.0)
    map_x = (tw * src_w).reshape(H, W).astype(np.float32)
    map_y = ((1.0 - tv) * src_h).reshape(H, W).astype(np.float32)

    arr = np.asarray(image.convert("RGB"))
    warped = cv2.remap(arr, map_x, map_y, interpolation=cv2.INTER_LINEAR,
                       borderMode=cv2.BORDER_CONSTANT, borderValue=(0, 0, 0))
    rgba = np.zeros((H, W, 4), dtype=np.uint8)
    rgba[..., :3] = warped
    rgba[..., 3] = np.where(mask2d, 255, 0).astype(np.uint8)

    meta = {
        "paper_px": [W, H],
        "ppmm": ppmm,
        "covered_px": int(mask2d.sum()),
        "paper_area_mm2": float(mask2d.sum() / (ppmm * ppmm)),
        "mirror_area_mm2": float(geo.R * 2.0 * patch.theta_half * (patch.z1 - patch.z0)),
    }
    return Image.fromarray(rgba, "RGBA"), meta


def patch_bbox(patch: MirrorPatch, geo: Geometry, n: int = 81):
    th = np.linspace(patch.theta_center - patch.theta_half,
                     patch.theta_center + patch.theta_half, n)
    zz = np.linspace(patch.z0, patch.z1, n)
    TH, ZZ = np.meshgrid(th, zz)
    P = mirror_to_paper(TH.ravel(), ZZ.ravel(), geo)
    J = jacobian_mirror_to_paper(TH.ravel(), ZZ.ravel(), geo)
    return {
        "x_min": float(P[:, 0].min()), "x_max": float(P[:, 0].max()),
        "y_min": float(P[:, 1].min()), "y_max": float(P[:, 1].max()),
        "jacobian_max": float(np.max(J)), "jacobian_min": float(np.min(J)),
        "visible": bool(np.all(geo.d * np.cos(TH.ravel()) > geo.R)),
    }
