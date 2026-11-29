import { useChat } from "@/chat";
import { FriendRequests } from "@/components/FriendRequests";
import { PageLoading } from "@/routes/page-loading";

export function RequestsPage() {
  const { loaded } = useChat();
  if (!loaded) return <PageLoading />;
  return (
    <main className="pt-8">
      <h1 className="font-bold text-5xl mb-8">Add a friend</h1>
      <div className="flex flex-col gap-4">
        <FriendRequests />
      </div>
    </main>
  );
}
