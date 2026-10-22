# -*- coding: utf-8 -*-
"""pulp 兼容层 —— 让 pulp 写法在浏览器沙箱（Pyodide / wasm）里直接可用。

为什么需要它：pulp 自带 CBC 求解器二进制（pulp/solverdir/ 下的 ELF / PE 可执行文件），
浏览器 WebAssembly 环境无法执行原生程序，所以 `pulp` 在 Pyodide 里永远 import 不了，
换镜像源、补 wheel 都解决不了。这里保留 pulp 的建模语法，求解交给 wasm 编译的
GLPK（optlang + swiglpk），LP / MILP 都能真解。

覆盖范围：建模常用子集 —— LpProblem / LpVariable(.dicts) / lpSum / lpDot /
LpConstraint / 变量算术 / += 添加目标或约束 / solve / .value() / LpStatus。
未覆盖：CBC 专有选项（timeLimit 等会被忽略）、多目标、稀疏高级接口。
"""

import sys

import optlang.glpk_interface as _glpk

__version__ = '2.7.0+pyodide-shim'

LpMinimize = 'min'
LpMaximize = 'max'
LpContinuous = 'continuous'
LpInteger = 'integer'
LpBinary = 'binary'

LpStatusNotSolved = 0
LpStatusOptimal = 1
LpStatusInfeasible = -1
LpStatusUnbounded = -2
LpStatusUndefined = -3

LpStatus = {
    0: 'Not Solved',
    1: 'Optimal',
    -1: 'Infeasible',
    -2: 'Unbounded',
    -3: 'Undefined',
}

_STATUS_IN = {
    'optimal': 1,
    'infeasible': -1,
    'unbounded': -2,
    'undefined': -3,
    'not solved': 0,
}

_INF = float('inf')


def _is_number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool)


class LpAffineExpression(object):
    """线性表达式：terms 以 id(变量) 为键，避免重载 __eq__ 后污染哈希。"""

    def __init__(self, e=None, constant=0.0):
        self.terms = {}
        self.constant = float(constant)
        if e is None:
            return
        if isinstance(e, dict):
            for key, coef in e.items():
                self._merge(key, coef)
        elif isinstance(e, (list, tuple)):
            for item in e:
                self.__iadd__(item)
        elif _is_number(e):
            self.constant += float(e)
        else:
            self.__iadd__(e)

    # ---- 内部维护 ----
    def _merge(self, var, coef):
        if isinstance(coef, LpAffineExpression) or _is_number(coef) is False:
            raise TypeError('表达式系数必须是数字')
        if coef == 0:
            return
        key = id(var)
        if key in self.terms:
            self.terms[key][1] += coef
            if self.terms[key][1] == 0:
                del self.terms[key]
        else:
            self.terms[key] = [var, float(coef)]

    def _absorb(self, other, factor=1.0):
        if other is None:
            return self
        if _is_number(other):
            self.constant += factor * float(other)
            return self
        if isinstance(other, LpAffineExpression):
            for var, coef in other.terms.values():
                self._merge(var, factor * coef)
            self.constant += factor * other.constant
            return self
        raise TypeError('不支持的表达式类型: %r' % (type(other),))

    def copy(self):
        expr = LpAffineExpression()
        expr.terms = {k: [v[0], v[1]] for k, v in self.terms.items()}
        expr.constant = self.constant
        return expr

    # ---- 算术 ----
    def __add__(self, other):
        return self.copy()._absorb(other, 1.0)

    def __radd__(self, other):
        return self.copy()._absorb(other, 1.0)

    def __iadd__(self, other):
        return self._absorb(other, 1.0)

    def __sub__(self, other):
        return self.copy()._absorb(other, -1.0)

    def __rsub__(self, other):
        return self.copy().__neg__()._absorb(other, 1.0)

    def __neg__(self):
        expr = LpAffineExpression()
        expr.terms = {k: [v[0], -v[1]] for k, v in self.terms.items()}
        expr.constant = -self.constant
        return expr

    def __mul__(self, other):
        if not _is_number(other):
            raise TypeError('只支持表达式乘标量')
        expr = LpAffineExpression()
        expr.terms = {k: [v[0], v[1] * other] for k, v in self.terms.items() if v[1] * other != 0}
        expr.constant = self.constant * other
        return expr

    __rmul__ = __mul__

    def __truediv__(self, other):
        if not _is_number(other):
            raise TypeError('只支持表达式除标量')
        return self.__mul__(1.0 / other)

    # ---- 比较：返回约束而不是布尔值，与 pulp 语义一致 ----
    def __eq__(self, other):
        return LpConstraint(self - other, lb=0.0, ub=0.0)

    def __le__(self, other):
        return LpConstraint(self - other, ub=0.0)

    def __ge__(self, other):
        return LpConstraint(self - other, lb=0.0)

    def __ne__(self, other):
        raise TypeError('pulp 不支持 != 约束')

    def __bool__(self):
        return True

    __nonzero__ = __bool__

    __hash__ = None

    def value(self):
        total = self.constant
        for var, coef in self.terms.values():
            if var.varValue is None:
                return None
            total += coef * var.varValue
        return total

    def _to_optlang(self):
        expr = self.constant
        for var, coef in self.terms.values():
            expr = expr + coef * var._lazy_var()
        return expr

    def __repr__(self):
        parts = ['%s %s' % (coef, var.name) for var, coef in sorted(
            self.terms.values(), key=lambda item: item[0].name)]
        if self.constant:
            parts.append(str(self.constant))
        return ' + '.join(parts) if parts else '0'


class LpConstraint(object):
    def __init__(self, e=None, name=None, lb=None, ub=None):
        self.expr = e if isinstance(e, LpAffineExpression) else LpAffineExpression(e)
        self.name = name
        self.lb = lb
        self.ub = ub

    @property
    def constant(self):
        return self.expr.constant

    def __repr__(self):
        return '%r %s <-> %s' % (self.expr, self.lb, self.ub)


class LpVariable(LpAffineExpression):
    _counter = [0]

    def __init__(self, name, lowBound=None, upBound=None, cat=LpContinuous, e=None):
        LpAffineExpression.__init__(self, None)
        LpVariable._counter[0] += 1
        self.name = str(name)
        self.terms = {id(self): [self, 1.0]}
        self.constant = 0.0
        self.lowBound = lowBound
        self.upBound = upBound
        # cat 允许传 'Integer' / 'Binary' / 'Continuous' 这类写法
        self.cat = cat.lower() if isinstance(cat, str) else cat
        self.varValue = None
        self._var = None

    # 注意：不要把 copy() 覆盖成 return self —— 那样 `x + 2*y` 会就地改掉 x 自己的
    # terms，变量身份和表达式混在一起，后续约束计算全部串味（曾导致目标值只算半截）。
    def _lazy_var(self):
        if self._var is None:
            # 整数变量的界必须是整数，optlang 不接受 ±inf —— 无界就用 None
            self._var = _glpk.Variable(
                self.name,
                lb=None if self.lowBound is None else self.lowBound,
                ub=None if self.upBound is None else self.upBound,
                type='integer' if self.cat in (LpInteger, LpBinary) else 'continuous',
            )
        return self._var

    def value(self):
        return self.varValue

    def valueOrDefault(self):
        return self.varValue if self.varValue is not None else 0.0

    @property
    def primal(self):
        return self.varValue

    @staticmethod
    def dicts(name, indexs, lowBound=None, upBound=None, cat=LpContinuous):
        return {index: LpVariable('%s_%s' % (name, index), lowBound, upBound, cat)
                for index in indexs}

    def __repr__(self):
        return self.name


class LpProblem(object):
    def __init__(self, name='NoName', sense=LpMinimize):
        self.name = str(name)
        self.sense = sense
        self.objective = LpAffineExpression()
        self.constraints = {}
        self.status = 0
        self.solutionTime = 0.0
        self._next = 0

    def __iadd__(self, other):
        if isinstance(other, LpConstraint):
            name = other.name or 'constraint_%d' % self._next
            self._next += 1
            other.name = name
            self.constraints[name] = other
            return self
        if isinstance(other, LpAffineExpression):
            if self.objective is not None and self.objective.terms:
                raise ValueError('目标函数已设置，pulp 兼容层不支持重复设置')
            self.objective = other.copy() if not isinstance(other, LpVariable) else other
            return self
        if isinstance(other, (tuple, list)) and len(other) == 2:
            constraint = other[0]
            constraint.name = other[1]
            self.constraints[other[1]] = constraint
            return self
        raise TypeError('无法把 %r 加入问题' % (type(other),))

    def addConstraint(self, constraint, name=None):
        if name:
            constraint.name = name
            self.constraints[name] = constraint
        else:
            self.__iadd__(constraint)

    def variables(self):
        seen = {}
        for var, _coef in self.objective.terms.values():
            seen[id(var)] = var
        for constraint in self.constraints.values():
            for var, _coef in constraint.expr.terms.values():
                seen[id(var)] = var
        return list(seen.values())

    def solve(self, solver=None, **kwargs):
        model = _glpk.Model(self.name)
        variables = self.variables()
        model.add([var._lazy_var() for var in variables])
        for constraint in self.constraints.values():
            model.add(_glpk.Constraint(
                constraint.expr._to_optlang(),
                lb=None if constraint.lb is None else constraint.lb,
                ub=None if constraint.ub is None else constraint.ub,
            ))
        model.objective = _glpk.Objective(
            self.objective._to_optlang(),
            direction='min' if self.sense == LpMinimize else 'max',
        )
        model.optimize()
        self.status = _STATUS_IN.get(str(model.status).lower(), -3)
        for var in variables:
            try:
                var.varValue = float(var._var.primal) if var._var.primal is not None else None
            except (TypeError, ValueError):
                var.varValue = None
        try:
            self.solutionTime = float(getattr(model, 'solution_time', 0.0) or 0.0)
        except (TypeError, ValueError):
            self.solutionTime = 0.0
        return self.status


class _DummySolver(object):
    """pulp 的求解器对象只保留可调用性 —— 真正的求解器固定是 GLPK。"""

    def __init__(self, *args, **kwargs):
        pass

    def available(self):
        return True

    def solve(self, problem):
        return problem.solve()


class PULP_CBC_CMD(_DummySolver):
    pass


class COIN_CMD(_DummySolver):
    pass


class GLPK_CMD(_DummySolver):
    pass


class HiGHS_CMD(_DummySolver):
    pass


class CPLEX_CMD(_DummySolver):
    pass


class GUROBI_CMD(_DummySolver):
    pass


class XPRESS_CMD(_DummySolver):
    pass


LpSolverDefault = PULP_CBC_CMD()


def lpSum(vector, start=0):
    expr = LpAffineExpression()
    expr._absorb(start, 1.0)
    for item in vector:
        expr._absorb(item, 1.0)
    return expr


def lpDot(v1, v2):
    pairs = list(zip(v1, v2))
    expr = LpAffineExpression()
    for left, right in pairs:
        if _is_number(left):
            expr._absorb(right, float(left))
        elif _is_number(right):
            expr._absorb(left, float(right))
        else:
            raise TypeError('lpDot 只支持一侧为数字')
    return expr


def value(x):
    if x is None:
        return None
    if hasattr(x, 'value'):
        return x.value()
    return x


sys.stderr.write('[sandbox] 已启用 pulp 兼容层，线性/混合整数规划由 GLPK(wasm) 求解\n')
