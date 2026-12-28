FROM node:24-bookworm-slim AS build
RUN apt-get update && apt-get install -y --no-install-recommends \
    g++ cmake ninja-build libopenmpi-dev openmpi-bin \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /src
COPY CMakeLists.txt .
COPY native/observe.hpp native/runner.cpp native/
COPY omp/kernel.hpp omp/
COPY mpi/CMakeLists.txt mpi/main.cpp mpi/kernel.hpp mpi/
COPY sequential/include/*.h sequential/include/
COPY sequential/third_party/*.h sequential/third_party/
COPY sequential/src/*.cpp sequential/src/
COPY sequential/tests/test_seq.cpp sequential/tests/
COPY sequential/tests/data/4x4_in.pgm sequential/tests/data/
COPY sequential/tests/expected/4x4.expected.pgm sequential/tests/expected/
RUN cmake -S . -B build/release -G Ninja -DCMAKE_BUILD_TYPE=Release \
    && cmake --build build/release --target seq test_seq ip_run ip_trace --parallel 2 \
    && ctest --test-dir build/release --output-on-failure

FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends \
    libgomp1 openmpi-bin tini \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build /src/build/release/ip_run /src/build/release/ip_trace ./build/release/
COPY package.json ./
COPY shared/cloud.ts shared/data.ts ./shared/
COPY server/api.ts server/launch.ts server/start.ts server/engine.ts ./server/
COPY tests/cloud.test.ts ./tests/
ENV HOST=0.0.0.0 PORT=10000 NODE_ENV=production
USER node
# Fail the build if the runtime image cannot execute all three native kernels and traces.
RUN node --test tests/cloud.test.ts
EXPOSE 10000
ENTRYPOINT ["/usr/bin/tini","--"]
CMD ["node","--max-old-space-size=128","server/start.ts"]
