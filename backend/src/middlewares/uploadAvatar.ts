/**
 * @fileoverview アバター画像アップロード用のmulter設定(保存先・ファイル名・サイズ・形式の制限)。
 */

import multer from "multer";
import path from "path";
import crypto from "crypto";
import fs from "fs";

/**
 * アバター画像の保存先ディレクトリ(express.static で /uploads として公開)
 */
const AVATAR_DIR = "uploads/avatars";

/**
 * アバター画像の保存先・ファイル名を決定するmulterのdiskStorage設定。
 * - 保存先: AVATAR_DIR配下(存在しなければ自動作成)
 * - ファイル名: crypto.randomUUID() + 元の拡張子(名前衝突・推測を防ぐ)
 */
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    // ディレクトリが無ければ作成
    if (!fs.existsSync(AVATAR_DIR)) {
      fs.mkdirSync(AVATAR_DIR, { recursive: true });
    }
    cb(null, AVATAR_DIR);
  },

  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname);
    const filename = `${crypto.randomUUID()}${ext}`;
    cb(null, filename);
  },
});

/**
 * アバター画像アップロード用のExpressミドルウェア(multer)。
 * ルートで `uploadAvatar.single("avatar")` のように使う想定。
 *
 * 制約:
 * - ファイルサイズ上限 2MB(超過時はmulterがエラーを投げる)
 * - image/* 以外のMIMEタイプは拒否(fileFilterでエラーを渡す)
 */
export const uploadAvatar = multer({
  storage,
  limits: {
    fileSize: 2 * 1024 * 1024, // 2MB
  },
  fileFilter: (req, file, cb) => {
    if (!file.mimetype.startsWith("image/")) {
      cb(new Error("画像ファイルのみアップロード可能です"));
      return;
    }
    cb(null, true);
  },
});
