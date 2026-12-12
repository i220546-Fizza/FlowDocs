import uuid

from sqlalchemy import UniqueConstraint
from sqlalchemy.orm import Mapped

from app.core.database import Base, Record
from app.modules.identity.models import company_fk


class StoredFile(Record, Base):
    __tablename__ = "files"
    __table_args__ = (UniqueConstraint("company_id", "id"),)

    company_id: Mapped[uuid.UUID] = company_fk()
    kind: Mapped[str]
    content_type: Mapped[str]
    size: Mapped[int]
    storage_key: Mapped[str]
