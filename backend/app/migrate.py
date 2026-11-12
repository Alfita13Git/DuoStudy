from app.db.migrations import upgrade_database


if __name__ == "__main__":
    path = upgrade_database()
    print(f"Migración aplicada: {path}")
