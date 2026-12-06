/**
 * @fileoverview ユーザーAPI(/api/users)。ログインユーザーのチャンネル情報取得とプロフィール更新を提供する。
 */

import { Router, Response } from "express";  
import prisma from "../lib/prisma";
import bcrypt from "bcrypt";
import { authMiddleware, AuthRequest } from "../middlewares/auth";
import { uploadAvatar } from "../middlewares/uploadAvatar";  

const router = Router();

/**
 * GET /api/users/me
 * ログイン中ユーザー自身のChannel情報(id/name/avatarUrl/bio)を取得する。
 * 未登録の場合もエラーにはせず200で { channel: null } を返し、
 * フロント側でnull判定して分岐させる設計。
 */
router.get("/me", authMiddleware, async (req: AuthRequest, res) => {
  try {
    if (!req.user) {
      return res.status(401).json({ message: "Unauthorized" });
    }

    const channel = await prisma.channel.findUnique({
      where: { userId: req.user.id },
      select: {
        id: true,
        name: true,
        avatarUrl: true,
        bio: true,
      },
    });

    // channel が null（未登録）でも 200 で返す
    // フロント側で null かどうかで分岐する
    res.json({ channel: channel ?? null });
  } catch (err) {
    console.error("🔥 Fetch channel error", err);
    res.status(500).json({ message: "Server error" });
  }
});

/**
 * PUT /api/users/me
 * ログイン中ユーザー自身のプロフィール(name/email/bio/avatar/password)を更新する。
 * - avatarはmultipart/form-dataで受け取り、アップロードがあれば置き換え、無ければ既存を維持
 * - passwordは指定があった場合のみbcryptでハッシュ化して更新(未指定なら変更しない)
 */
router.put("/me", authMiddleware, uploadAvatar.single("avatar"), async (req: AuthRequest, res: Response) => {
    const userId = req.user!.id;
    const { name, email, bio, password } = req.body;

    try {
      const avatarUrl = req.file
        ? `/uploads/avatars/${req.file.filename}`
        : undefined;

      const updateData: any = {
        name,
        email,
        bio: bio ?? null,
        ...(avatarUrl && { avatarUrl }),
      };

      if (password) {
        updateData.password = await bcrypt.hash(password, 10);
      }

      const user = await prisma.user.update({
        where: { id: userId },
        data: updateData,
      });

      // パスワード(ハッシュ)はレスポンスに含めない
      const { password: _, ...safeUser } = user;
      return res.json({ user: safeUser });
    } catch (err) {
      console.error("[PUT /api/users/me]", err);
      return res.status(500).json({ error: "更新に失敗しました" });
    }
  }
);

export default router;