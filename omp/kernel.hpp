#pragma once
#include <omp.h>
#include <vector>
#ifndef _OPENMP
#error Enable OpenMP when compiling the thread kernel
#endif
#include "../native/observe.hpp"

void histogram_equalization_omp(const int* image, int num_pixels, int* output)
{
    const int num_bins = 256;
    int bins[num_bins] = {};
    int mapping[num_bins] = {};
    std::vector<int> thread_totals(omp_get_max_threads(), 0);

#pragma omp parallel
    {

        int local_bins[num_bins] = {};
        int id = omp_get_thread_num();
        int running_count = 0;
        IP_EVENT(id, "count")
        IP_TEAM(id, omp_get_num_threads())

        // Compute histogram in parallel
#pragma omp for nowait
        for (int i = 0; i < num_pixels; i++) {
            local_bins[image[i]]++;
            IP_RANGE(id, pixels, i)
        }
        IP_EVENT(id, "wait")

        // Merge local histograms into global histogram
#pragma omp critical
        {
            IP_EVENT(id, "merge")
            for (int i = 0; i < num_bins; i++)
                bins[i] += local_bins[i];
            IP_EVENT(id, "unlock")
        }

        IP_EVENT(id, "barrier")
        // Wait until all threads finish merging their local histograms
#pragma omp barrier

        IP_EVENT(id, "prefix")
        // Compute cumulative probabilities in parallel
        // Each thread computes its own cumulative count for its portion of the bins
        // Each thread has its own local running count, which is then stored in the global mapping array
#pragma omp for schedule(static) nowait
        for (int i = 0; i < num_bins; i++) {
            running_count += bins[i];
            IP_RANGE(id, bins, i)
            mapping[i] = running_count;
        }

        // Store the final cumulative count for this thread in the thread_totals array
        thread_totals[id] = running_count;
        IP_EVENT(id, "totals")

        // Wait until all threads store their cumulative counts
#pragma omp barrier

        IP_EVENT(id, "offset")
        // Each thread calculates its local offset based on the cumulative counts of all previous threads
        int offset = 0;
        for (int t = 0; t < id; t++)
            offset += thread_totals[t];

        IP_OFFSET(id, offset)
        IP_EVENT(id, "normalize")
        // Apply the offset to the mapping array to get the final cumulative counts
        // Normalize the cumulative counts to get the new pixel intensities
#pragma omp for schedule(static)
        for (int i = 0; i < num_bins; i++) {
            int cumulative_count = mapping[i] + offset;
            mapping[i] = static_cast<int>(
                255LL * cumulative_count / num_pixels
                );
        }

        IP_EVENT(id, "remap")
        // Apply the new mapping to each pixel in parallel
#pragma omp for nowait
        for (int i = 0; i < num_pixels; i++) {
            output[i] = mapping[image[i]];
            IP_RANGE(id, mapped, i)
        }
        IP_EVENT(id, "done")
    }
}
