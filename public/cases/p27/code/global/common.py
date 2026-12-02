"""公共层：附件读取、天文量、大气衰减、光伏板几何与逐日积分。

路径在 case_config.py 顶部维护；本模块只做 sciences，不写任何展示文本。
所有函数均可被 q1/q2/q3 与验算脚本独立调用。
"""
import math
import zipfile
import xml.etree.ElementTree as ET

import case_config as cfg

cfg.prepare_outputs()
RESULT_DIR = cfg.RESULT_DIR
DATA_DIR = cfg.DATA_DIR

# ---------- 题面固定参数（题面第 1 页） ----------
LAT_DEG = 30 + 35 / 60          # 北纬 30°35′
LON_DEG = 114 + 19 / 60         # 东经 114°19′
STD_LON_DEG = 120.0             # 北京时间中央经线
ATM_KM = 1000.0                 # 大气层等效厚度
EARTH_R_KM = 6371.0             # 地球平均半径
D2R = math.pi / 180

# sheet2：1–12 月大气层外辐射强度 W/m²（附件“Sheet2”）
I0_MONTH = {1: 1405, 2: 1394, 3: 1378, 4: 1353, 5: 1334, 6: 1316,
            7: 1308, 8: 1315, 9: 1330, 10: 1350, 11: 1372, 12: 1392}

# 2025 年（非闰年）每月 15 日的年积日
MONTH_DAYS = (31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31)
DAYS_15 = []
_acc = 0
for _d in MONTH_DAYS:
    _acc += _d
    DAYS_15.append(_acc - _d + 15)
DAYS_15 = tuple(DAYS_15)

# 标定日：2023-05-23 → 年积日 143，月份 5
CAL_DAY = 143
CAL_MONTH = 5
MIN_ALT_DEG = 8.0               # 剔除太阳高度角极低的测点

# ---------- XLSX 直解（仅用标准库） ----------
_NS = {'m': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}


def sheet_rows(sheet_name='Sheet1'):
    """读取附件中同名工作表的 A/B 列数值行，返回 [(float, float), ...]。"""
    path = cfg.attachment_path('附件.xlsx')
    with zipfile.ZipFile(path) as z:
        shared = []
        if 'xl/sharedStrings.xml' in z.namelist():
            ss = ET.fromstring(z.read('xl/sharedStrings.xml'))
            for si in ss.findall('m:si', _NS):
                shared.append(''.join(t.text or '' for t in si.iter(
                    '{http://schemas.openxmlformats.org/spreadsheetml/2006/main}t')))
        wb = ET.fromstring(z.read('xl/workbook.xml'))
        rels = ET.fromstring(z.read('xl/_rels/workbook.xml.rels'))
        relmap = {r.get('Id'): r.get('Target') for r in rels}
        rid = None
        for s in wb.findall('.//m:sheet', _NS):
            if s.get('name') == sheet_name:
                rid = s.get('{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id')
                break
        if rid is None:
            raise KeyError('附件中无工作表 ' + sheet_name)
        target = relmap[rid].lstrip('/')
        if not target.startswith('xl/'):
            target = 'xl/' + target
        root = ET.fromstring(z.read(target))
        out = []
        for row in root.findall('.//m:sheetData/m:row', _NS):
            cells = {}
            for c in row.findall('m:c', _NS):
                ref = c.get('r', '')
                col = ''.join(ch for ch in ref if ch.isalpha())
                if col not in ('A', 'B'):
                    continue
                v = c.find('m:v', _NS)
                if v is None:
                    continue
                val = v.text
                if c.get('t') == 's':
                    val = shared[int(val)]
                try:
                    cells[col] = float(val)
                except (TypeError, ValueError):
                    pass
            if 'A' in cells and 'B' in cells:
                out.append((cells['A'], cells['B']))
        return out


def load_sheet1():
    """2023-05-23 地面水平面直射强度 [(北京时间/日, W/m²)]。"""
    return [(t, v) for t, v in sheet_rows('Sheet1') if t > 0.1]


def load_sheet2():
    """1–12 月大气层外辐射强度 {月: W/m²}，以附件为准。"""
    table = {}
    for month, val in sheet_rows('Sheet2'):
        m = int(month)
        if 1 <= m <= 12:
            table[m] = float(val)
    return table or dict(I0_MONTH)


# ---------- 天文量 ----------
def declination(day):
    """Cooper 公式太阳赤纬（弧度）。"""
    return 23.45 * math.sin(2 * math.pi * (284 + day) / 365) * D2R


def equation_of_time(day):
    """时差 EoT（分钟），太阳时 = 北京时间 + EoT + 4(经度-120)。"""
    b = 2 * math.pi * (day - 81) / 364
    return 9.87 * math.sin(2 * b) - 7.53 * math.cos(b) - 1.5 * math.sin(b)


def solar_time_min(t_bj_day, day):
    return t_bj_day * 1440 + 4 * (LON_DEG - STD_LON_DEG) + equation_of_time(day)


def hour_angle(t_bj_day, day):
    return (solar_time_min(t_bj_day, day) / 60 - 12) * 15 * D2R


def sun_vector(t_bj_day, day):
    """返回 (东分量, 北分量, 天顶分量, sin高度角)。坐标基底：东/北/上。"""
    w = hour_angle(t_bj_day, day)
    dec = declination(day)
    sp, cp = math.sin(LAT_DEG * D2R), math.cos(LAT_DEG * D2R)
    sd, cd = math.sin(dec), math.cos(dec)
    sin_alt = sp * sd + cp * cd * math.cos(w)
    east = -cd * math.sin(w)
    north = sd * cp - sp * cd * math.cos(w)
    return east, north, sin_alt, sin_alt


def atmospheric_path(sin_alt):
    """球壳大气路径长度 km：L = sqrt((R+H)^2 - (R cos α)^2) - R sin α。"""
    if sin_alt <= 0:
        return math.inf
    return math.sqrt((EARTH_R_KM + ATM_KM) ** 2 - (EARTH_R_KM * math.cos(math.asin(sin_alt))) ** 2) \
        - EARTH_R_KM * sin_alt


def beam_irradiance(t_bj_day, day, month, k, i0_table=None):
    """大气衰减后的法向直射辐照度 DNI（W/m²）。"""
    i0 = (i0_table or I0_MONTH)[month]
    s_e, s_n, s_u, sin_alt = sun_vector(t_bj_day, day)
    if sin_alt <= 0:
        return 0.0
    return i0 * math.exp(-k * atmospheric_path(sin_alt))


# ---------- 衰减系数标定 ----------
def calibrate_k(verbose=False):
    """由 sheet1 水平直射观测反演衰减系数 k（1/km）。

    I_h = DNI·sinα, DNI = I0_5·exp(-k L)，故 k_i = ln(I0_5 / (I_h/sinα)) / L_i，
    取高度角 > 8° 测点的算术平均。返回 (k, 明细列表)。
    """
    obs = load_sheet1()
    i0_table = load_sheet2()
    i0_cal = i0_table.get(CAL_MONTH, I0_MONTH[CAL_MONTH])
    detail = []
    for t, ih in obs:
        s_e, s_n, s_u, sin_alt = sun_vector(t, CAL_DAY)
        if sin_alt <= math.sin(MIN_ALT_DEG * D2R) or ih <= 0:
            continue
        alpha = math.asin(sin_alt)
        ln = atmospheric_path(sin_alt)
        dni = ih / sin_alt
        ki = math.log(i0_cal / dni) / ln
        detail.append({'t_bj_day': t, 'ih': ih, 'sin_alt': sin_alt,
                       'alt_deg': alpha / D2R, 'path_km': ln, 'dni': dni, 'k': ki})
    if not detail:
        raise RuntimeError('sheet1 没有可用测点')
    k = sum(d['k'] for d in detail) / len(detail)
    if verbose:
        print('k = %.8f 1/km, 测点 %d 个, 高度角 %.1f–%.1f°'
              % (k, len(detail), min(d['alt_deg'] for d in detail), max(d['alt_deg'] for d in detail)))
    return k, detail


# ---------- 光伏板几何 ----------
def panel_normal(gamma, beta):
    """方位角 gamma（南 0，东正）、仰角 beta（水平 0）对应的单位法向 (东,北,上)。"""
    return (math.sin(beta) * math.sin(gamma),
            -math.sin(beta) * math.cos(gamma),
            math.cos(beta))


def incidence_cosine(t_bj_day, day, gamma, beta):
    """太阳光线与板法向夹角余弦，背面受光取 0。"""
    s_e, s_n, s_u, sin_alt = sun_vector(t_bj_day, day)
    if sin_alt <= 0:
        return 0.0
    n_e, n_n, n_u = panel_normal(gamma, beta)
    return max(0.0, s_e * n_e + s_n * n_n + s_u * n_u)


def panel_irradiance(t_bj_day, day, month, gamma, beta, k, i0_table=None):
    return beam_irradiance(t_bj_day, day, month, k, i0_table) * incidence_cosine(t_bj_day, day, gamma, beta)


# ---------- 逐日积分 ----------
def integrate_day(day, month, gamma, beta, k, step=1 / 288, i0_table=None, thresholds=(150.0, 100.0)):
    """返回一天内的峰值辐照度、总能量、达标时长。

    能量单位 Wh/m²（对 W/m² 在小时上积分）；时长单位小时。
    上午/下午按太阳时 12:00 划分，阈值分别为 thresholds[0]/[1]。
    """
    energy = 0.0
    peak = 0.0
    morning_h = afternoon_h = 0.0
    t = 0.0
    n = int(round(1 / step))
    am_thr, pm_thr = thresholds
    for _ in range(n):
        ci = incidence_cosine(t, day, gamma, beta)
        irr = beam_irradiance(t, day, month, k, i0_table) * ci if ci > 0 else 0.0
        energy += irr * step * 24
        if irr > peak:
            peak = irr
        if ci > 0 and irr > 0:
            if solar_time_min(t, day) < 720:
                if irr > am_thr:
                    morning_h += step * 24
            else:
                if irr > pm_thr:
                    afternoon_h += step * 24
        t += step
    return {'peak_w_m2': peak, 'energy_wh_m2': energy,
            'qualified_h': morning_h + afternoon_h,
            'morning_h': morning_h, 'afternoon_h': afternoon_h}


def annual_metrics(gamma, beta, k, i0_table=None, step=1 / 288, thresholds=(150.0, 100.0)):
    """12 个代表日的日均总能量 Wh/m² 与日均达标小时。"""
    rows = []
    for month, day in enumerate(DAYS_15, 1):
        r = integrate_day(day, month, gamma, beta, k, step, i0_table, thresholds)
        r.update(month=month, day_of_year=day)
        rows.append(r)
    return {'avg_energy_wh_m2': sum(r['energy_wh_m2'] for r in rows) / 12,
            'avg_qualified_h': sum(r['qualified_h'] for r in rows) / 12,
            'rows': rows}


def write_csv(path, header, rows):
    with open(path, 'w', encoding='utf-8-sig', newline='') as f:
        f.write(','.join(header) + '\n')
        for r in rows:
            f.write(','.join(str(x) for x in r) + '\n')


def write_json(path, obj):
    import json
    with open(path, 'w', encoding='utf-8') as f:
        json.dump(obj, f, ensure_ascii=False, indent=2)
