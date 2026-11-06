# -*- coding: utf-8 -*-
"""2026 ICM Problem E：被动式太阳能遮阳设计
   问题二 —— 挑檐遮挡角判据 + 两校配置能耗估算
   调查演易 自动生成 · 可直接运行（纯标准库）
"""
import math

# ---------- 1. 两校参数 ----------
SITES = {
    "Sungrove": dict(lat=30.5, HDD=1450, CDD=1180, Ueq=0.95, Qutil=8.0, Qbase=150.0, Qexcess=15.8),
    "Borealis": dict(lat=55.0, HDD=4250, CDD=240,  Ueq=0.94, Qutil=6.4, Qbase=44.0,  Qexcess=2.0),
}
COP_H, COP_C = 0.95, 3.4
PICK = {"Sungrove": dict(dh=1.00, wwr=0.30, mass=200),
        "Borealis": dict(dh=0.35, wwr=0.45, mass=300)}

# ---------- 2. 太阳几何 ----------
def alt_noon(lat, decl):
    """正午太阳高度角（度）"""
    return 90 - abs(lat - decl)

def decl(doy):
    """赤纬（度）"""
    return 23.45 * math.sin(math.radians(360 * (284 + doy) / 365))

def beta_of(dh):
    """挑檐遮挡角 beta = arctan(D/H)"""
    return math.degrees(math.atan(dh))

def shading_rates(lat, dh):
    """返回 (夏季遮挡率, 冬季保留率) —— 能量加权简化估算"""
    aS, aW = alt_noon(lat, 23.45), alt_noon(lat, -23.45)
    b = beta_of(dh)
    block = 1 - (b / aS) ** 2 * 0.5
    keep = 1 - (max(0.0, b - aW) / b) ** 2 * 0.3
    return aS, aW, b, block, keep

# ---------- 3. 能耗（度日法） ----------
def energy(s):
    heat = (s["Ueq"] * s["HDD"] * 24 / 1000 - s["Qutil"]) / COP_H
    cool = (s["Qbase"] + s["Qexcess"]) / COP_C
    return heat, cool

print("=" * 64)
print("2026 ICM E 题 · 被动式太阳能 · 两校配置与能耗")
print("=" * 64)
for name, s in SITES.items():
    p = PICK[name]
    aS, aW, b, block, keep = shading_rates(s["lat"], p["dh"])
    ok = aW < b < aS                       # 冬入夏挡几何校验
    heat, cool = energy(s)
    print(f"[{name}] φ={s['lat']}°  夏至/冬至正午 {aS:.2f}°/{aW:.2f}°")
    print(f"  挑檐 D/H={p['dh']:.2f} → β={b:.1f}°  可行域 D/H∈({math.tan(math.radians(aW)):.2f}, {math.tan(math.radians(aS)):.2f})")
    print(f"  几何校验: {'PASS 冬入夏挡' if ok else 'FAIL'}")
    print(f"  夏季遮挡 {block*100:.0f}% / 冬季保留 {keep*100:.0f}%  南向 WWR={p['wwr']}  热惰性 {p['mass']}mm")
    print(f"  能耗: 供暖 {heat:.1f} + 制冷 {cool:.1f} = {heat+cool:.1f} kWh/m²·年")
print("=" * 64)
print("结论：纬度差 24.5°，策略镜像——Sungrove 深挑檐小窗，Borealis 浅挑檐大窗")
