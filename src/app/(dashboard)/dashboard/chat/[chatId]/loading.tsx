import type { JSX } from "react";
import Skeleton from "react-loading-skeleton";

export default function Load() {
  return (
    <div className="chat-loading">
      <Skeleton className="skeleton-gap" height={40} width={400} />
      <div className="chat-loading-scroll">
        <div className="chat-loading-outer">
          <div className="chat-loading-panel">
            <div className="chat-loading-list">
              <div className="chat-loading-column">
                <div className="chat-loading-grid">
                  <div className="chat-loading-mine">
                    <div className="chat-loading-row-mine">
                      <div className="avatar-frame-md">
                        <Skeleton width={40} height={40} borderRadius={999} />
                      </div>
                      <div className="chat-loading-bubble-mine">
                        <Skeleton
                          className="chat-loading-line"
                          width={150}
                          height={20}
                        />
                      </div>
                    </div>
                  </div>
                  <div className="chat-loading-mine">
                    <div className="chat-loading-row-mine">
                      <div className="avatar-frame-md">
                        <Skeleton width={40} height={40} borderRadius={999} />
                      </div>
                      <div className="chat-loading-bubble-mine">
                        <Skeleton
                          className="chat-loading-line"
                          width={150}
                          height={20}
                        />
                      </div>
                    </div>
                  </div>
                  <div className="chat-loading-theirs">
                    <div className="chat-loading-row-theirs">
                      <div className="avatar-frame-md">
                        <Skeleton width={40} height={40} borderRadius={999} />
                      </div>
                      <div className="chat-loading-bubble-theirs">
                        <Skeleton
                          className="chat-loading-line"
                          width={150}
                          height={20}
                        />
                      </div>
                    </div>
                  </div>
                  <div className="chat-loading-mine">
                    <div className="chat-loading-row-mine">
                      <div className="avatar-frame-md">
                        <Skeleton width={40} height={40} borderRadius={999} />
                      </div>
                      <div className="chat-loading-bubble-mine">
                        <Skeleton
                          className="chat-loading-line"
                          width={150}
                          height={20}
                        />
                      </div>
                    </div>
                  </div>
                  <div className="chat-loading-theirs">
                    <div className="chat-loading-row-theirs">
                      <div className="avatar-frame-md">
                        <Skeleton width={40} height={40} borderRadius={999} />
                      </div>
                      <div className="chat-loading-bubble-theirs">
                        <Skeleton
                          className="chat-loading-line"
                          width={150}
                          height={20}
                        />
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
