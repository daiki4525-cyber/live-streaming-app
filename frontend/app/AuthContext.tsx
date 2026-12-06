"use client";

import { createContext, useContext, useEffect, useState } from "react";

type User = {
  userId: number;
  name?: string;
  email?: string;
};

type AuthContextType = {
  user: User | null;
  token: string | null;
  login: (token: string, user: User) => void;
  logout: () => void;
};

const AuthContext = createContext<AuthContextType | undefined>(undefined);

/**
 * アプリ全体の認証状態(token/user)を管理するProvider。
 * トークン・ユーザー情報をlocalStorageに永続化し、
 * マウント時にそこから復元することでリロード後もログイン状態を維持する。
 */
export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);

  // 初回マウント時、localStorageに保存済みのtoken/userがあれば復元する
  useEffect(() => {
    const savedToken = localStorage.getItem("token");
    const savedUser = localStorage.getItem("user");

    if (savedToken && savedUser) {
      setToken(savedToken);
      setUser(JSON.parse(savedUser));
    }
  }, []);

  /**
   * ログイン成功後に呼ぶ。token/userをlocalStorageに保存しつつstateも更新する。
   */
  const login = (token: string, user: User) => {
    localStorage.setItem("token", token);
    localStorage.setItem("user", JSON.stringify(user));
    setToken(token);
    setUser(user);
  };

  /**
   * ログアウト。localStorageのtoken/userを削除しstateをリセットする。
   */
    const logout = () => {
    localStorage.removeItem("token");
    localStorage.removeItem("user");
    setToken(null);
    setUser(null);
  };

  return (
    <AuthContext.Provider value={{ token, user, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

/**
 * AuthContextから認証状態(token/user)とlogin/logout関数を取得するフック。
 * AuthProviderの外で呼ばれた場合はエラーを投げる。
 */
export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
