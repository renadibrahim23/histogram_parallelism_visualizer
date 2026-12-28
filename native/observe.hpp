#pragma once
// Normal builds erase every observation, including per-iteration bookkeeping.
#ifdef IP_OBSERVE
#include <chrono>
#include <map>
#include <vector>
#include <string>
namespace capture {
using clock = std::chrono::steady_clock;
using ranges = std::vector<std::pair<int, int>>;
struct alignas(64) Worker {
    int team = 1, offset = 0;
    ranges pixels, bins, mapped;
    std::vector<std::pair<const char*, double>> events;
    void mark(const char* name);
};
inline clock::time_point origin;
inline std::vector<Worker> workers;
inline void Worker::mark(const char* name) {
    double us = std::chrono::duration<double, std::micro>(clock::now() - origin).count();
    events.emplace_back(name, us);
}
inline void append(ranges& spans, int i) {
    if (spans.empty() || spans.back().second != i) spans.emplace_back(i, i);
    ++spans.back().second;
}
}
#define IP_EVENT(id, label) capture::workers[id].mark(label);
#define IP_TEAM(id, value) capture::workers[id].team = value;
#define IP_OFFSET(id, value) capture::workers[id].offset = value;
#else
#define IP_EVENT(id, label)
#define IP_TEAM(id, value)
#define IP_OFFSET(id, value)
#endif
#ifdef IP_CAPTURE_RANGES
#define IP_RANGE(id, field, i) capture::append(capture::workers[id].field, i);
#else
#define IP_RANGE(id, field, i)
#endif
