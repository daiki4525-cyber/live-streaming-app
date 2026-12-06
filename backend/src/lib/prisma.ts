/**
 * @fileoverview PrismaClient(DB接続)の共有インスタンス。アプリ全体でこの1つを使い回す。
 */

import { PrismaClient } from "@prisma/client";

/**
 * MySQLに接続するPrismaClient
 * @type {PrismaClient}
 */
const prisma = new PrismaClient();

export default prisma;
