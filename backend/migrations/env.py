from alembic import context

from app.core.db import Base, engine
from app import models  # noqa: F401  (registers tables)

with engine.connect() as connection:
    context.configure(connection=connection, target_metadata=Base.metadata, render_as_batch=True,
                      include_object=lambda obj, name, type_, *_: not (type_ == "table" and name.startswith("knowledge_fts")))
    with context.begin_transaction():
        context.run_migrations()
