"""Closing a company, and removing its data once the waiting period has passed."""

import logging
import shutil
from datetime import UTC, datetime, timedelta
from pathlib import Path

from sqlalchemy import delete, select

from app.core.config import get_settings
from app.core.database import SessionLocal
from app.modules.company.models import Company

logger = logging.getLogger("flowdocs")


def purge_closed() -> int:
    """Deletes companies closed longer ago than the waiting period. Returns how many."""
    before = datetime.now(UTC) - timedelta(days=get_settings().close_grace_days)
    with SessionLocal(info={"system": True}) as db:
        ids = list(db.scalars(select(Company.id).where(Company.closed_at < before)))
        for company_id in ids:
            # Every table that holds company data cascades from this row.
            db.execute(delete(Company).where(Company.id == company_id))
            db.commit()
            folder = Path(get_settings().storage_dir) / str(company_id)
            shutil.rmtree(folder, ignore_errors=True)
            logger.info("Purged closed company %s", company_id)
    return len(ids)
