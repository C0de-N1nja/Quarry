const express = require('express');
const router = express.Router();
const eventBus = require('../services/event-bus');

router.get('/stream', (req, res) => {
  eventBus.subscribe(req, res);
});

router.get('/status', (req, res) => {
  res.json({
    success: true,
    clients: eventBus.getClientCount(),
    seq: eventBus.seq
  });
});

module.exports = router;
