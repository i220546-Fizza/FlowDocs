from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base, Record


class Company(Record, Base):
    __tablename__ = "companies"

    name: Mapped[str]
    legal_name: Mapped[str] = mapped_column(default="")
    tax_number: Mapped[str] = mapped_column(default="")
    email: Mapped[str] = mapped_column(default="")
    phone: Mapped[str] = mapped_column(default="")
    address: Mapped[str] = mapped_column(default="")
    city: Mapped[str] = mapped_column(default="")
    country: Mapped[str] = mapped_column(default="Pakistan")
    currency: Mapped[str] = mapped_column(default="PKR")
    timezone: Mapped[str] = mapped_column(default="Asia/Karachi")
