# SQLAlchemy: rules

Generated from `rules/sqlalchemy/` by `agent-skills manifest --write`; change the rule files, not this one.

- **sqlalchemy/no-engine-execute** (high, 2.0+): SQLAlchemy 2 code runs statements on a connection and commits explicitly. Fix: Open a connection with `with engine.connect() as conn:` (or `engine.begin()`) and call `conn.commit()`. [source](https://docs.sqlalchemy.org/en/20/changelog/migration_20.html)
- **sqlalchemy/text** (high, 2.0+): Raw SQL strings are wrapped in `text()`. Fix: Wrap the string and bind values as parameters. [source](https://docs.sqlalchemy.org/en/20/changelog/migration_20.html)
- **sqlalchemy/select** (medium, 2.0+): SQLAlchemy 2 queries use `select()` with `session.execute()` or `session.scalars()`. Fix: Build a `select()` and run it through the session. [source](https://docs.sqlalchemy.org/en/20/changelog/migration_20.html)
- **sqlalchemy/typed-mapping** (low, 2.0+): New SQLAlchemy 2 models use `Mapped[...]` with `mapped_column()` in a `DeclarativeBase` subclass, one style per module. Fix: Write new models in the typed style and keep one style per module. [source](https://docs.sqlalchemy.org/en/20/changelog/migration_20.html)
