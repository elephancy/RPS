const express = require("express");
const router = express.Router();
const { authenticate, authorize } = require("../middleware/auth");
const controller = require("../controllers/taskController");

router.get("/", authenticate, controller.getAllTasks);
router.get('/admin', authenticate, authorize('admin', 'game-master'), controller.getAdminTasks);
router.post("/complete", authenticate, controller.completeTask);
router.post('/create', authenticate, authorize('admin', 'game-master'), controller.createTask);
router.delete('/:id', authenticate, authorize('admin', 'game-master'), controller.deleteTask);

module.exports = router;
