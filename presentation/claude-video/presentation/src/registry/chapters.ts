import type { ChapterDef } from "./types";
import { Dots } from "../chapters/01-dots/Dots";
import { narrations as DOTS_NARRATIONS } from "../chapters/01-dots/narrations";
import { Tune } from "../chapters/02-tune/Tune";
import { narrations as TUNE_NARRATIONS } from "../chapters/02-tune/narrations";
import { Which } from "../chapters/03-which/Which";
import { narrations as WHICH_NARRATIONS } from "../chapters/03-which/narrations";

export const CHAPTERS: ChapterDef[] = [
  {
    id: "dots",
    title: "一个点，还是一片条纹",
    narrations: DOTS_NARRATIONS,
    Component: Dots,
  },
  {
    id: "tune",
    title: "两个旋钮：电压与缝距",
    narrations: TUNE_NARRATIONS,
    Component: Tune,
  },
  {
    id: "which",
    title: "知道路径，干涉就没了",
    narrations: WHICH_NARRATIONS,
    Component: Which,
  },
];
