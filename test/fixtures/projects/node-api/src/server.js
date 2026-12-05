/*
 * Orders API fixture: one Express route that lists orders.
 */
import express from 'express'

const app = express()
app.get('/orders', (req, res) => res.json([]))
app.listen(3000)
