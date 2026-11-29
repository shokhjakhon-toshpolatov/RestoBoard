"""Finance (manager only): P&L, money calendar, cash-up, expenses, recurring costs, budgets, discount report."""
from __future__ import annotations

from datetime import date, timedelta
from decimal import Decimal
from typing import Literal

import psycopg.errors as pge
from fastapi import APIRouter, Depends, Query, Response
from pydantic import BaseModel, Field, model_validator

from .. import auth, db
from ..errors import ApiError
from ..services import finance as fin
from ..services.costing import today

router = APIRouter(dependencies=[Depends(auth.require_manager)])
Category = Literal["rent", "salaries", "utilities", "supplies", "marketing", "maintenance", "taxes", "other"]
BudgetLine = Literal["rent", "salaries", "utilities", "supplies", "marketing", "maintenance", "taxes", "other", "stock", "revenue"]
PaidFrom = Literal["till", "bank"]
Money = Field(gt=0, le=Decimal("100000000000"))


def _range(a: date | None, b: date | None) -> tuple[date, date]:
    """Default: this calendar month so far."""
    b = b or today()
    a = a or b.replace(day=1)
    if a > b or (b - a).days > 3660:
        raise ApiError(422, "invalid_date_range", "Invalid date range")
    return a, b


# ------------------------------------------------------------------------------------------ reports
@router.get("/finance/pnl")
def pnl(from_: date | None = Query(default=None, alias="from"), to: date | None = None,
        prev_from: date | None = None, prev_to: date | None = None):
    """prev_from / prev_to: the period to compare with (e.g. the same days last month); default = the days just before."""
    a, b = _range(from_, to)
    if (prev_from is None) != (prev_to is None) or (prev_from and prev_from > prev_to):
        raise ApiError(422, "invalid_date_range", "Invalid date range")
    with db.tx() as conn:
        return fin.profit_and_loss(conn, a, b, prev_from, prev_to)


@router.get("/finance/calendar")
def calendar(year: int | None = Query(default=None, ge=2000, le=2100)):
    with db.tx() as conn:
        return fin.money_calendar(conn, year or today().year)


@router.get("/reports/discounts")
def discounts(days: int = Query(default=30, ge=1, le=3650)):
    with db.tx() as conn:
        return fin.discounts_report(conn, days)


# ------------------------------------------------------------------------------------------ cash-up
@router.get("/finance/cashup")
def get_cashup(day: date | None = Query(default=None, alias="date")):
    with db.tx() as conn:
        return fin.cashup(conn, day or today())


@router.get("/finance/cashup/history")
def cashup_history(days: int = Query(default=30, ge=1, le=366)):
    with db.tx() as conn:
        return fin.cashup_history(conn, days)


class CountIn(BaseModel):
    opening_float: Decimal = Field(default=Decimal(0), ge=0, le=Decimal("100000000000"))
    counted_cash: Decimal = Field(ge=0, le=Decimal("100000000000"))
    note: str = Field(default="", max_length=500)


@router.put("/finance/cashup/{day}")
def save_count(day: date, body: CountIn, user: dict = Depends(auth.require_manager)):
    if day > today():
        raise ApiError(422, "cashup_future", "Cannot close a day that has not happened yet")
    with db.tx() as conn:
        conn.execute(
            "INSERT INTO cash_counts (day, opening_float, counted_cash, note, counted_by) VALUES (%s,%s,%s,%s,%s) "
            "ON CONFLICT (day) DO UPDATE SET opening_float = EXCLUDED.opening_float, counted_cash = EXCLUDED.counted_cash, "
            "note = EXCLUDED.note, counted_by = EXCLUDED.counted_by, counted_at = now()",
            (day, body.opening_float, body.counted_cash, body.note.strip(), user["user_id"]))
        return fin.cashup(conn, day)


@router.delete("/finance/cashup/{day}", status_code=204)
def reopen_day(day: date):
    with db.tx() as conn:
        conn.execute("DELETE FROM cash_counts WHERE day = %s", (day,))
    return Response(status_code=204)


# ------------------------------------------------------------------------------------------ expenses
EXPENSE_SQL = ("SELECT e.expense_id AS id, e.spent_on, e.category, e.amount, e.description, e.paid_from, e.supplier_id, "
               "s.name AS supplier_name, e.template_id, e.created_at FROM expenses e LEFT JOIN suppliers s USING (supplier_id)")


class ExpenseIn(BaseModel):
    spent_on: date
    category: Category
    amount: Decimal = Money
    description: str = Field(default="", max_length=160)
    paid_from: PaidFrom = "bank"
    supplier_id: int | None = None


@router.get("/finance/expenses")
def list_expenses(from_: date | None = Query(default=None, alias="from"), to: date | None = None, category: Category | None = None):
    end = to or today()
    start = from_ or end - timedelta(days=89)
    if start > end:
        raise ApiError(422, "invalid_date_range", "Invalid date range")
    with db.tx() as conn:
        fin.materialize_recurring(conn)
        where, params = ["e.spent_on BETWEEN %s AND %s"], [start, end]
        if category:
            where.append("e.category = %s"); params.append(category)
        return conn.execute(EXPENSE_SQL + " WHERE " + " AND ".join(where) + " ORDER BY e.spent_on DESC, e.expense_id DESC",
                            params).fetchall()


def _write_expense(conn, sql: str, params: tuple) -> int:
    try:
        row = conn.execute(sql, params).fetchone()
    except pge.ForeignKeyViolation:
        raise ApiError(422, "unknown_supplier", "Unknown supplier") from None
    if row is None:
        raise ApiError(404, "expense_not_found", "Expense not found")
    return row["expense_id"]


@router.post("/finance/expenses", status_code=201)
def add_expense(b: ExpenseIn, user: dict = Depends(auth.require_manager)):
    if b.spent_on > today():
        raise ApiError(422, "expense_future", "Expense date cannot be in the future")
    with db.tx() as conn:
        eid = _write_expense(conn, "INSERT INTO expenses (spent_on, category, amount, description, paid_from, supplier_id, created_by) "
                             "VALUES (%s,%s,%s,%s,%s,%s,%s) RETURNING expense_id",
                             (b.spent_on, b.category, b.amount, b.description.strip(), b.paid_from, b.supplier_id, user["user_id"]))
        return conn.execute(EXPENSE_SQL + " WHERE e.expense_id = %s", (eid,)).fetchone()


@router.put("/finance/expenses/{expense_id}")
def edit_expense(expense_id: int, b: ExpenseIn):
    if b.spent_on > today():
        raise ApiError(422, "expense_future", "Expense date cannot be in the future")
    with db.tx() as conn:
        _write_expense(conn, "UPDATE expenses SET spent_on=%s, category=%s, amount=%s, description=%s, paid_from=%s, supplier_id=%s "
                       "WHERE expense_id=%s RETURNING expense_id",
                       (b.spent_on, b.category, b.amount, b.description.strip(), b.paid_from, b.supplier_id, expense_id))
        return conn.execute(EXPENSE_SQL + " WHERE e.expense_id = %s", (expense_id,)).fetchone()


@router.delete("/finance/expenses/{expense_id}", status_code=204)
def delete_expense(expense_id: int):
    with db.tx() as conn:
        if not conn.execute("DELETE FROM expenses WHERE expense_id = %s", (expense_id,)).rowcount:
            raise ApiError(404, "expense_not_found", "Expense not found")
    return Response(status_code=204)


# ------------------------------------------------------------------------------------------ recurring
TEMPLATE_SQL = ("SELECT template_id AS id, name, category, amount, day_of_month, paid_from, starts_on, active, generated_through "
                "FROM expense_templates")


class TemplateIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    category: Category
    amount: Decimal = Money
    day_of_month: int = Field(default=1, ge=1, le=28)
    paid_from: PaidFrom = "bank"
    starts_on: date | None = None
    active: bool = True


@router.get("/finance/recurring")
def list_recurring():
    with db.tx() as conn:
        return conn.execute(TEMPLATE_SQL + " ORDER BY active DESC, name").fetchall()


@router.post("/finance/recurring", status_code=201)
def add_recurring(b: TemplateIn):
    with db.tx() as conn:
        tid = conn.execute(
            "INSERT INTO expense_templates (name, category, amount, day_of_month, paid_from, starts_on, active) "
            "VALUES (%s,%s,%s,%s,%s,%s,%s) RETURNING template_id",
            (b.name.strip(), b.category, b.amount, b.day_of_month, b.paid_from, b.starts_on or today().replace(day=1), b.active)).fetchone()["template_id"]
        fin.materialize_recurring(conn)
        return conn.execute(TEMPLATE_SQL + " WHERE template_id = %s", (tid,)).fetchone()


@router.put("/finance/recurring/{template_id}")
def edit_recurring(template_id: int, b: TemplateIn):
    """Changes apply to future occurrences; expenses already created keep their amounts (edit those one by one)."""
    with db.tx() as conn:
        row = conn.execute(
            "UPDATE expense_templates SET name=%s, category=%s, amount=%s, day_of_month=%s, paid_from=%s, "
            "starts_on=COALESCE(%s, starts_on), active=%s WHERE template_id=%s RETURNING template_id",
            (b.name.strip(), b.category, b.amount, b.day_of_month, b.paid_from, b.starts_on, b.active, template_id)).fetchone()
        if row is None:
            raise ApiError(404, "recurring_not_found", "Recurring cost not found")
        fin.materialize_recurring(conn)
        return conn.execute(TEMPLATE_SQL + " WHERE template_id = %s", (template_id,)).fetchone()


@router.delete("/finance/recurring/{template_id}", status_code=204)
def delete_recurring(template_id: int):
    """Stops future occurrences; expenses already recorded stay."""
    with db.tx() as conn:
        if not conn.execute("DELETE FROM expense_templates WHERE template_id = %s", (template_id,)).rowcount:
            raise ApiError(404, "recurring_not_found", "Recurring cost not found")
    return Response(status_code=204)


# ------------------------------------------------------------------------------------------ budgets
class BudgetLineIn(BaseModel):
    category: BudgetLine
    monthly_amount: Decimal | None = Field(default=None, ge=0, le=Decimal("100000000000"))   # null / 0 = no budget


class BudgetsIn(BaseModel):
    lines: list[BudgetLineIn] = Field(max_length=20)

    @model_validator(mode="after")
    def _unique(self):
        if len({x.category for x in self.lines}) != len(self.lines):
            raise ValueError("duplicate category")
        return self


def _budgets(conn) -> list[dict]:
    have = {r["category"]: r["monthly_amount"] for r in conn.execute("SELECT * FROM budgets").fetchall()}
    return [{"category": c, "monthly_amount": have.get(c)} for c in fin.BUDGET_LINES]


@router.get("/finance/budgets")
def get_budgets():
    with db.tx() as conn:
        return _budgets(conn)


@router.put("/finance/budgets")
def put_budgets(b: BudgetsIn):
    with db.tx() as conn:
        for x in b.lines:
            if x.monthly_amount:
                conn.execute("INSERT INTO budgets (category, monthly_amount) VALUES (%s,%s) "
                             "ON CONFLICT (category) DO UPDATE SET monthly_amount = EXCLUDED.monthly_amount", (x.category, x.monthly_amount))
            else:
                conn.execute("DELETE FROM budgets WHERE category = %s", (x.category,))
        return _budgets(conn)
