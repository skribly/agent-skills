---
id: data/split-before-fit
title: "Preprocessing is fitted on the training split only, inside a pipeline, never on the whole dataset."
severity: high
applies: "*.py, *.ipynb"
review-only: "Whether a fit sees the test rows depends on the data flow across the notebook or module."
skill: review
source: "scikit-learn, common pitfalls, data leakage"
url: https://scikit-learn.org/stable/common_pitfalls.html#data-leakage
since: 0.3.0
---

## Why

A scaler, imputer or feature selector fitted before the split has seen the test rows, so the test score is better than the model will ever be on new data.

## Fix

Split first, then put the preprocessing and the model in one `Pipeline` and fit it on the training split; cross-validation then refits it per fold.

## Examples

```python
# bad
X = StandardScaler().fit_transform(X)
X_train, X_test, y_train, y_test = train_test_split(X, y)
# good
X_train, X_test, y_train, y_test = train_test_split(X, y, random_state=0)
model = make_pipeline(StandardScaler(), LogisticRegression()).fit(X_train, y_train)
```
