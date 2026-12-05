---
id: data/control-randomness
title: "Every random split, sampler and estimator gets an explicit `random_state` or seed."
severity: low
applies: "*.py, *.ipynb"
review-only: "A split or estimator call spans several lines, so a line cannot show that the seed is missing."
skill: review
source: "scikit-learn, common pitfalls, controlling randomness"
url: https://scikit-learn.org/stable/common_pitfalls.html#controlling-randomness
since: 0.3.0
---

## Why

Unseeded runs give different splits and scores each time, so a change cannot be told apart from noise and a result cannot be reproduced.

## Fix

Pass an integer `random_state` (or a `numpy.random.Generator` built from one seed) to splits, cross-validation and estimators, and record the seed with the result.

## Examples

```python
# bad
train_test_split(X, y)
# good
train_test_split(X, y, random_state=42)
```
