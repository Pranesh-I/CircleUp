"""ISO 4217 codes of money in use. Precious metals, funds and test codes are left out."""
from __future__ import annotations

CURRENCIES = frozenset("""
AED AFN ALL AMD AOA ARS AUD AWG AZN BAM BBD BDT BHD BIF BMD BND BOB BRL BSD BTN BWP BYN BZD CAD CDF CHF CLP CNY COP CRC
CUP CVE CZK DJF DKK DOP DZD EGP ERN ETB EUR FJD FKP GBP GEL GHS GIP GMD GNF GTQ GYD HKD HNL HTG HUF IDR ILS INR IQD IRR
ISK JMD JOD JPY KES KGS KHR KMF KPW KRW KWD KYD KZT LAK LBP LKR LRD LSL LYD MAD MDL MGA MKD MMK MNT MOP MRU MUR MVR MWK
MXN MYR MZN NAD NGN NIO NOK NPR NZD OMR PAB PEN PGK PHP PKR PLN PYG QAR RON RSD RUB RWF SAR SBD SCR SDG SEK SGD SHP SLE
SOS SRD SSP STN SVC SYP SZL THB TJS TMT TND TOP TRY TTD TWD TZS UAH UGX USD UYU UZS VES VND VUV WST XAF XCD XCG XOF XPF
YER ZAR ZMW ZWG
""".split())

#: Digits after the decimal point where they are not 2, from ISO 4217. The apps have the same table.
_DIGITS = dict.fromkeys("BIF CLP DJF GNF ISK JPY KMF KRW PYG RWF UGX VND VUV XAF XOF XPF".split(), 0) | dict.fromkeys(
    "BHD IQD JOD KWD LYD OMR TND".split(), 3)


def describe(amount_minor: int, code: str) -> str:
    """For people: "₹500", "₹1,250.50" or "EUR 12.00". Exactly, without floating-point numbers."""
    digits = _DIGITS.get(code, 2)
    whole, rest = divmod(amount_minor, 10 ** digits)
    fraction = f".{rest:0{digits}}" if digits else ""
    if code == "INR":
        return f"₹{whole:,}{fraction if rest else ''}"
    return f"{code} {whole:,}{fraction}"
