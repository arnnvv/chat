import { Skeleton } from "@/components/ui/skeleton";

export function ChatLoading() {
  return (
    <div class="flex h-full flex-col items-center">
      <Skeleton class="mb-4" height={40} width={400} />
      <div class="max-h-full w-full flex-1 overflow-y-scroll">
        <div class="flex h-full flex-auto flex-col p-6">
          <div class="flex h-full flex-auto shrink-0 flex-col rounded-2xl bg-gray-50 p-4">
            <div class="mb-4 flex h-full flex-col overflow-x-auto">
              <div class="flex h-full flex-col">
                <div class="grid grid-cols-12 gap-y-2">
                  <div class="col-start-6 col-end-13 rounded-lg p-3">
                    <div class="flex flex-row-reverse items-center justify-start">
                      <div class="relative h-10 w-10">
                        <Skeleton width={40} height={40} borderRadius={999} />
                      </div>
                      <div class="relative mr-3 rounded-xl border border-gray-100 bg-indigo-100 px-4 py-2 text-sm text-black">
                        <Skeleton class="ml-2" width={150} height={20} />
                      </div>
                    </div>
                  </div>
                  <div class="col-start-6 col-end-13 rounded-lg p-3">
                    <div class="flex flex-row-reverse items-center justify-start">
                      <div class="relative h-10 w-10">
                        <Skeleton width={40} height={40} borderRadius={999} />
                      </div>
                      <div class="relative mr-3 rounded-xl border border-gray-100 bg-indigo-100 px-4 py-2 text-sm text-black">
                        <Skeleton class="ml-2" width={150} height={20} />
                      </div>
                    </div>
                  </div>
                  <div class="col-start-1 col-end-8 rounded-lg p-3">
                    <div class="flex flex-row items-center">
                      <div class="relative h-10 w-10">
                        <Skeleton width={40} height={40} borderRadius={999} />
                      </div>
                      <div class="relative ml-3 rounded-xl border border-gray-100 bg-white px-4 py-2 text-sm">
                        <Skeleton class="ml-2" width={150} height={20} />
                      </div>
                    </div>
                  </div>
                  <div class="col-start-6 col-end-13 rounded-lg p-3">
                    <div class="flex flex-row-reverse items-center justify-start">
                      <div class="relative h-10 w-10">
                        <Skeleton width={40} height={40} borderRadius={999} />
                      </div>
                      <div class="relative mr-3 rounded-xl border border-gray-100 bg-indigo-100 px-4 py-2 text-sm text-black">
                        <Skeleton class="ml-2" width={150} height={20} />
                      </div>
                    </div>
                  </div>
                  <div class="col-start-1 col-end-8 rounded-lg p-3">
                    <div class="flex flex-row items-center">
                      <div class="relative h-10 w-10">
                        <Skeleton width={40} height={40} borderRadius={999} />
                      </div>
                      <div class="relative ml-3 rounded-xl border border-gray-100 bg-white px-4 py-2 text-sm">
                        <Skeleton class="ml-2" width={150} height={20} />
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
