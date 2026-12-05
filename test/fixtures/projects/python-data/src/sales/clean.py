"""Sales report fixture: drops empty rows from an export."""

import pandas as pd


def clean(frame: pd.DataFrame) -> pd.DataFrame:
    return frame.dropna(how="all")
