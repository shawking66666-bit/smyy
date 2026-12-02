#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""公共层：附件读取、成本引擎、通用算子。四问只依赖这一份。"""
import io
import json
import os
import re
import zipfile
import xml.etree.ElementTree as ET

# 路径统一在同目录 case_config.py 的「路径设置｜只改这里」修改
import case_config as cfg

M = '{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'
R = '{http://schemas.openxmlformats.org/officeDocument/2006/relationships}'
PRODUCTS = ['N182', 'N210sq', 'N210rect', 'P210']
LABELS = ['N型182', 'N型210方', 'N型210矩', 'P型210']
MONTHS = 8
PIECE_WAGE = 0.04
MUD_CREDIT = 0.02
TAX_RATE = 0.15
DEPRECIATION = 1200000.0
BUSINESS_TAX = 138000.0


def col_num(ref):
    s = re.match(r'[A-Z]+', ref).group(0)
    n = 0
    for ch in s:
        n = n * 26 + ord(ch) - 64
    return n


def find_attach():
    return cfg.attachment_path(cfg.PRODUCTION_FILE, *cfg.PRODUCTION_ALIASES)


def read_xlsx(path):
    z = zipfile.ZipFile(path)
    ss = []
    if 'xl/sharedStrings.xml' in z.namelist():
        root = ET.fromstring(z.read('xl/sharedStrings.xml'))
        for si in root.findall(M + 'si'):
            ss.append(''.join(t.text or '' for t in si.iter(M + 't')))
    wb = ET.fromstring(z.read('xl/workbook.xml'))
    rels = ET.fromstring(z.read('xl/_rels/workbook.xml.rels'))
    rmap = {r.attrib['Id']: r.attrib['Target'] for r in rels}
    book = {}
    for sh in wb.find(M + 'sheets'):
        name = sh.attrib['name']
        target = rmap[sh.attrib[R + 'id']]
        sp = target if target.startswith('xl/') else 'xl/' + target.lstrip('/')
        root = ET.fromstring(z.read(sp))
        rows = {}
        for row in root.findall('.//' + M + 'sheetData/' + M + 'row'):
            rn = int(row.attrib['r'])
            cells = {}
            for c in row.findall(M + 'c'):
                ref = c.attrib.get('r')
                v = c.find(M + 'v')
                val = v.text if v is not None else None
                if c.attrib.get('t') == 's' and val is not None:
                    val = ss[int(val)]
                elif val is not None:
                    try:
                        val = float(val)
                    except ValueError:
                        pass
                cells[ref] = val
            rows[rn] = cells
        book[name] = rows
    return book


def cv(book, sheet, row, col):
    return book[sheet].get(row, {}).get(col)


def block_rows(book, sheet, label, count):
    starts = [r for r, cells in book[sheet].items()
              if cells.get('A' + str(r)) == label]
    if len(starts) != 1:
        raise ValueError('%s 中 %s 出现 %d 次' % (sheet, label, len(starts)))
    s = starts[0]
    return [s + i for i in range(count)]


def load_data():
    path = find_attach()
    book = read_xlsx(path)
    d = {'source': os.path.basename(path), 'products': PRODUCTS, 'labels': LABELS}
    q, p, ip, unit, uc10k, ingot10k, elec10k, other10k, pub = [], [], [], [], [], [], [], [], []
    pcols = ['B', 'C', 'D', 'E', 'F', 'G', 'H', 'I']
    price_cols = ['C', 'D', 'E', 'F', 'G', 'H', 'I', 'J']
    d['elec_price'] = [float(cv(book, '耗材价格', 3, price_cols[m] + '3')) for m in range(MONTHS)]
    vc_cols = [('F', 'G'), ('H', 'I'), ('J', 'K'), ('L', 'M')]
    for m in range(MONTHS):
        sr = 1 + 7 * m
        pr = 1 + 8 * m
        vr = 1 + 32 * m
        ur = 1 + 10 * m
        lr = 2 + 16 * m
        q.append([float(cv(book, '销售收入', sr + 2 + k, 'E' + str(sr + 2 + k))) for k in range(4)])
        p.append([float(cv(book, '销售收入', sr + 2 + k, 'D' + str(sr + 2 + k))) for k in range(4)])
        ip.append([float(cv(book, '硅料单耗计算', pr + 2 + k, 'D' + str(pr + 2 + k))) for k in range(4)])
        unit.append([float(cv(book, '硅料单耗计算', pr + 2 + k, 'H' + str(pr + 2 + k))) for k in range(4)])
        uc10k.append([float(cv(book, '生产变动成本', vr + 25, c + str(vr + 25))) for c in ['G', 'I', 'K', 'M']])
        ingot10k.append([float(cv(book, '生产变动成本', vr + 2, c + str(vr + 2))) for c in ['G', 'I', 'K', 'M']])
        elec10k.append([float(cv(book, '生产变动成本', vr + 3, c + str(vr + 3))) for c in ['G', 'I', 'K', 'M']])
        other10k.append([uc10k[-1][k] - ingot10k[-1][k] - elec10k[-1][k] for k in range(4)])
        pub.append(float(cv(book, '生产公用成本', ur + 9, 'E' + str(ur + 9))))
        if m == 0:
            d['fixed_labor'] = []
            d['variable_labor'] = []
        d['fixed_labor'].append(float(cv(book, '人工成本', lr + 1, 'F' + str(lr + 1))))
        d['variable_labor'].append(float(cv(book, '人工成本', lr + 2, 'F' + str(lr + 2))))
    d.update(q=q, p=p, ingot_price=ip, unit_cons=unit, unit_vc_10k=uc10k,
             ingot_cost_10k=ingot10k, elec_cost_10k=elec10k, other_cost_10k=other10k,
             public_cost=pub)
    d['elec_usage_10k'] = [float(cv(book, '生产变动成本', 4, c + '4')) for c in ['F', 'H', 'J', 'L']]
    d['selling'] = [float(cv(book, '销售费用', 20, pcols[m] + '20')) for m in range(MONTHS)]
    d['admin'] = [float(cv(book, '管理费用', 24, pcols[m] + '24')) for m in range(MONTHS)]
    d['finance'] = [float(cv(book, '财务费用', 5, pcols[m] + '5')) for m in range(MONTHS)]
    d['sum_revenue'] = [float(cv(book, '汇总', 2, pcols[m] + '2')) for m in range(MONTHS)]
    d['sum_profit'] = [float(cv(book, '汇总', 12, pcols[m] + '12')) for m in range(MONTHS)]
    d['sum_net'] = [float(cv(book, '汇总', 14, pcols[m] + '14')) for m in range(MONTHS)]
    return d


def monthly_parts(d, m, q=None, p=None):
    q = d['q'][m] if q is None else q
    p = d['p'][m] if p is None else p
    revenue = sum(q[k] * p[k] for k in range(4))
    prod_vc = sum(q[k] / 10000.0 * d['unit_vc_10k'][m][k] for k in range(4))
    mud = MUD_CREDIT * sum(q)
    piece = sum(q) * PIECE_WAGE
    fixed = d['public_cost'][m] + d['fixed_labor'][m] + DEPRECIATION + BUSINESS_TAX
    fixed += d['selling'][m] + d['admin'][m] + d['finance'][m]
    profit = revenue - prod_vc + mud - piece - fixed
    return dict(revenue=revenue, prod_vc=prod_vc, mud=mud, piece=piece,
                fixed=fixed, profit=profit, net=profit * (1 - TAX_RATE))


def forecast_parts(q, p, ingot_price, elec_price, other_10k, public_cost,
                   fixed_labor, selling, admin, finance, unit_cons=None,
                   elec_usage_10k=None):
    unit = unit_cons if unit_cons is not None else [0.0144, 0.0189, 0.0164, 0.0212]
    eu = elec_usage_10k if elec_usage_10k is not None else [400.0, 536.68, 520.4, 520.4]
    ingot = [unit[k] * 10000.0 * ingot_price[k] for k in range(4)]
    elec = [eu[k] * elec_price for k in range(4)]
    prod_vc = sum(q[k] / 10000.0 * (ingot[k] + elec[k] + other_10k[k]) for k in range(4))
    mud = MUD_CREDIT * sum(q)
    piece = PIECE_WAGE * sum(q)
    revenue = sum(q[k] * p[k] for k in range(4))
    fixed = public_cost + fixed_labor + DEPRECIATION + BUSINESS_TAX + selling + admin + finance
    profit = revenue - prod_vc + mud - piece - fixed
    return dict(revenue=revenue, prod_vc=prod_vc, mud=mud, piece=piece,
                fixed=fixed, profit=profit, net=profit * (1 - TAX_RATE),
                ingot_10k=ingot, elec_10k=elec)


def gm11(series, h=1):
    x0 = [float(v) for v in series]
    if len(x0) < 4:
        raise ValueError('GM(1,1) 至少需要 4 个点')
    x1 = []
    s = 0.0
    for v in x0:
        s += v
        x1.append(s)
    b1, b2 = [], []
    for i in range(1, len(x0)):
        z = 0.5 * (x1[i] + x1[i - 1])
        b1.append([-z, 1.0])
        b2.append(x0[i])
    s11 = sum(row[0] * row[0] for row in b1)
    s12 = sum(row[0] for row in b1)
    s22 = float(len(b1))
    t1 = sum(b1[i][0] * b2[i] for i in range(len(b1)))
    t2 = sum(b2)
    det = s11 * s22 - s12 * s12
    if abs(det) < 1e-12:
        a, b = 0.0, t2 / s22
    else:
        a = (t1 * s22 - s12 * t2) / det
        b = (s11 * t2 - s12 * t1) / det
    n = len(x0)
    if abs(a) < 1e-9:
        xn = x1[-1] + b * h
    else:
        xn = (x0[0] - b / a) * pow(2.718281828459045, -a * n) + b / a
    return xn - x1[-1]


def holt(series, alpha=0.5, beta=0.3, h=1):
    y = [float(v) for v in series]
    level, trend = y[0], y[1] - y[0]
    for v in y[1:]:
        prev = level
        level = alpha * v + (1 - alpha) * (level + trend)
        trend = beta * (level - prev) + (1 - beta) * trend
    return level + h * trend


def rolling_backtest(series):
    y = [float(v) for v in series]
    out = {'gm': [], 'holt': []}
    for j in range(4, len(y)):
        train = y[:j]
        out['gm'].append((gm11(train), y[j]))
        out['holt'].append((holt(train), y[j]))
    return out


def mape(pairs):
    vals = [abs(a - b) / abs(b) for a, b in pairs if b]
    return sum(vals) / len(vals) if vals else float('inf')


def rmse(pairs):
    vals = [(a - b) ** 2 for a, b in pairs]
    return (sum(vals) / len(vals)) ** 0.5 if vals else float('inf')


def ols(x, y):
    n = len(x)
    mx, my = sum(x) / n, sum(y) / n
    sxx = sum((v - mx) ** 2 for v in x)
    sxy = sum((x[i] - mx) * (y[i] - my) for i in range(n))
    b = sxy / sxx
    return my - b * mx, b


def write_csv(path, header, rows):
    with io.open(cfg.result_path(path), 'w', encoding='utf-8-sig', newline='') as f:
        f.write(','.join(header) + '\n')
        for row in rows:
            f.write(','.join(str(v) for v in row) + '\n')


def write_json(path, obj):
    with io.open(cfg.result_path(path), 'w', encoding='utf-8') as f:
        json.dump(obj, f, ensure_ascii=False, indent=2)
