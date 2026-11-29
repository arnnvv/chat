import { notFound, redirect } from "next/navigation";
import type { JSX } from "react";
import { getCurrentSession, getPaginatedMessages } from "@/actions";
import ChatInterface from "@/components/ChatInterface";
import { areFriends, findUserWithDevices } from "@/lib/db/queries";
import type { SafeUserWithDevices } from "@/lib/safe-user";

// Reads the session and redirects before rendering, so render per request
// (Next 16 Cache Components otherwise requires a Suspense boundary).
export const instant = false;

export default async function Page({
  params,
}: {
  params: Promise<{
    chatId: string;
  }>;
}) {
  const { chatId } = await params;
  const { user: session } = await getCurrentSession();
  if (!session) {
    redirect("/login");
  }
  const [userId1, userId2] = chatId.split("--").map(Number);
  if (session.id !== userId1 && session.id !== userId2) {
    notFound();
  }
  const chatPartnerId = session.id === userId1 ? userId2 : userId1;

  if (!(await areFriends(session.id, chatPartnerId))) {
    notFound();
  }

  const [partnerData, sessionData, { messages: initialBatch }] =
    await Promise.all([
      findUserWithDevices(chatPartnerId),
      findUserWithDevices(session.id),
      getPaginatedMessages(chatId, null),
    ]);
  if (!partnerData || !sessionData) {
    notFound();
  }
  const initialMessages = initialBatch.reverse();
  return (
    <ChatInterface
      chatId={chatId}
      chatPartner={partnerData as SafeUserWithDevices}
      sessionUser={sessionData as SafeUserWithDevices}
      initialMessages={initialMessages}
    />
  );
}
