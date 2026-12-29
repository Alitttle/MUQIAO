"""Configure an operator from the host terminal, independently of customer accounts."""

import argparse
import getpass
import re

from sqlalchemy import delete, select

from .auth import password_hash
from .db import Session
from .ops_models import Operator, OpsAudit, OpsSession
from .schema import upgrade


def configure(db, login, password, reset=False):
    login = login.strip().lower()
    if not re.fullmatch(r"[a-z0-9][a-z0-9_.@+-]{2,99}", login):
        raise ValueError("运营登录名须为 3–100 位英文、数字或 . _ @ + -。")
    if not 12 <= len(password) <= 128:
        raise ValueError("密码长度须为 12–128 个字符。")
    operator = db.scalar(select(Operator).where(Operator.login == login))
    if bool(operator) != reset:
        raise ValueError("新增时请使用未注册的运营登录名，重置已有账号时请加 --reset。")
    if operator:
        operator.failed = operator.retry_after = 0
        db.execute(delete(OpsSession).where(OpsSession.operator == operator.id))
    else:
        operator = Operator(login=login)
        db.add(operator)
    operator.password = password_hash(password)
    db.flush()
    db.add(
        OpsAudit(
            operator="本机终端",
            action="重置运营口令" if reset else "创建运营账号",
            target=operator.login,
            reason="本机交互式配置",
        )
    )
    return operator


def main():
    parser = argparse.ArgumentParser(description="初始化幕桥本机运营账号")
    parser.add_argument(
        "--reset", action="store_true", help="重置已有运营账号并撤销所有旧会话"
    )
    args = parser.parse_args()
    login = input("运营登录名：")
    secret = getpass.getpass("运营密码（至少 12 个字符）：")
    if getpass.getpass("再次输入密码：") != secret:
        raise SystemExit("两次输入的密码不同。")
    upgrade()
    try:
        with Session.begin() as db:
            configure(db, login, secret, args.reset)
    except ValueError as exc:
        raise SystemExit(str(exc)) from None
    print("运营账号已配置。请在本机打开 /admin/ 登录。")


if __name__ == "__main__":
    main()
