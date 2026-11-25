import { Router } from "express";
import {
  closeRoom,
  createRoom,
  getRoomDetails,
  joinRoomByPin,
  listPublicRooms,
} from "../controllers/roomController";
import { requireAuth } from "../middleware/auth";

const router = Router();

router.get("/", listPublicRooms);
router.post("/", requireAuth, createRoom);
router.post("/join", requireAuth, joinRoomByPin);
router.get("/:id", getRoomDetails);
router.delete("/:id", requireAuth, closeRoom);

export default router;
