"""Secrets loading abstraction.

Local/dev: environment / .env via os.environ.
Production: swap EnvSecretsProvider for Vault/AWS Secrets Manager without
changing call sites.
"""
from __future__ import annotations

import os
from typing import Optional, Protocol


class SecretsProvider(Protocol):
    def get(self, name: str, default: Optional[str] = None) -> Optional[str]:
        ...


class EnvSecretsProvider:
    """Read secrets from process environment (populated by dotenv or the host)."""

    def get(self, name: str, default: Optional[str] = None) -> Optional[str]:
        value = os.environ.get(name)
        if value is None or value == "":
            return default
        return value


_provider: SecretsProvider = EnvSecretsProvider()


def set_secrets_provider(provider: SecretsProvider) -> None:
    global _provider
    _provider = provider


def get_secret(name: str, default: Optional[str] = None) -> Optional[str]:
    return _provider.get(name, default)
