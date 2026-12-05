# Express: rules

Generated from `rules/express/` by `agent-skills manifest --write`; change the rule files, not this one.

- **express/named-wildcard** (high, 5+): An Express 5 route names its wildcard and writes an optional part in braces. Fix: Give the wildcard a name (`*splat`) and put optional parts in braces (`{/:id}`). [source](https://expressjs.com/en/guide/migrating-5.html)
- **express/removed-methods** (high, 5+): Express 5 code uses `app.delete()`, `req.params`, `res.sendStatus()` and `res.status().json()`. Fix: `app.del()` becomes `app.delete()`, `req.param(name)` becomes `req.params`, `req.body` or `req.query` (whichever holds it), `res.send(status)` becomes `res.sendStatus(status)` and `res.json(obj, status)` becomes `res.status(status).json(obj)`. [source](https://expressjs.com/en/guide/migrating-5.html)
- **express/async-errors** (medium, 5+): Express 5 handlers let a rejected promise reach the error middleware without wrappers. Fix: Drop `express-async-errors` and try/catch blocks that only call `next(err)`. [source](https://expressjs.com/en/guide/migrating-5.html)
- **express/body-undefined** (medium, 5+): A route that reads `req.body` has a body parser registered before it. Fix: Register `express.json()` or `express.urlencoded()` for the routes that read the body. [source](https://expressjs.com/en/guide/migrating-5.html)
