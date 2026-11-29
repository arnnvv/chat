import { Skeleton } from "@/components/ui/skeleton";

export function ChatLoading() {
  return (
    <div class="chat-loading">
      <Skeleton class="skeleton-gap" height={40} width={400} />
      <div class="chat-loading-scroll">
        <div class="chat-loading-outer">
          <div class="chat-loading-panel">
            <div class="chat-loading-list">
              <div class="chat-loading-column">
                <div class="chat-loading-grid">
                  <div class="chat-loading-mine">
                    <div class="chat-loading-row-mine">
                      <div class="avatar-frame-md">
                        <Skeleton width={40} height={40} borderRadius={999} />
                      </div>
                      <div class="chat-loading-bubble-mine">
                        <Skeleton class="chat-loading-line" width={150} height={20} />
                      </div>
                    </div>
                  </div>
                  <div class="chat-loading-mine">
                    <div class="chat-loading-row-mine">
                      <div class="avatar-frame-md">
                        <Skeleton width={40} height={40} borderRadius={999} />
                      </div>
                      <div class="chat-loading-bubble-mine">
                        <Skeleton class="chat-loading-line" width={150} height={20} />
                      </div>
                    </div>
                  </div>
                  <div class="chat-loading-theirs">
                    <div class="chat-loading-row-theirs">
                      <div class="avatar-frame-md">
                        <Skeleton width={40} height={40} borderRadius={999} />
                      </div>
                      <div class="chat-loading-bubble-theirs">
                        <Skeleton class="chat-loading-line" width={150} height={20} />
                      </div>
                    </div>
                  </div>
                  <div class="chat-loading-mine">
                    <div class="chat-loading-row-mine">
                      <div class="avatar-frame-md">
                        <Skeleton width={40} height={40} borderRadius={999} />
                      </div>
                      <div class="chat-loading-bubble-mine">
                        <Skeleton class="chat-loading-line" width={150} height={20} />
                      </div>
                    </div>
                  </div>
                  <div class="chat-loading-theirs">
                    <div class="chat-loading-row-theirs">
                      <div class="avatar-frame-md">
                        <Skeleton width={40} height={40} borderRadius={999} />
                      </div>
                      <div class="chat-loading-bubble-theirs">
                        <Skeleton class="chat-loading-line" width={150} height={20} />
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
