import { Router, type IRouter } from "express";
import healthRouter from "./health";
import storeRouter from "./store";
import authRouter from "./auth";

const router: IRouter = Router();

router.use(healthRouter);
router.use(authRouter);
router.use(storeRouter);

export default router;
