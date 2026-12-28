#pragma once
#include <mpi.h>
constexpr int NUM_BINS = 256;
#include "../native/observe.hpp"

// Split 'total' items into 'size' nearly equal blocks
static void split(int total, int size, int* counts, int* displs)
{
    for (int i = 0, offset = 0; i < size; i++) {
        counts[i] = total / size + (i < total % size ? 1 : 0);
        displs[i] = offset;
        offset += counts[i];
    }
}

// image and output are only used on rank 0 of comm.
// Pixels are 1 byte each, so 4x less data is sent than with int.
static void histogramEqualizationMPI(const unsigned char* image, int numPixels,
                                     unsigned char* output,
                                     unsigned char* local,
                                     const int* counts, const int* displs,
                                     const int* binCounts,
                                     const int* binDispls, MPI_Comm comm)
{
    int rank;
    MPI_Comm_rank(comm, &rank);
    int n = counts[rank];

    IP_EVENT(0, "scatter")
    MPI_Scatterv(image, counts, displs, MPI_UNSIGNED_CHAR,
                 local, n, MPI_UNSIGNED_CHAR, 0, comm);

    // Local histogram, then merge into the global one
    IP_EVENT(0, "count")
    int localBins[NUM_BINS] = {0};
    int bins[NUM_BINS];
    for (int i = 0; i < n; i++)
        localBins[local[i]]++;
    IP_EVENT(0, "reduce")
    MPI_Allreduce(localBins, bins, NUM_BINS, MPI_INT, MPI_SUM, comm);

    // Cumulative counts: each process handles its own block of bins
    IP_EVENT(0, "prefix")
    int first = binDispls[rank];
    int binCount = binCounts[rank];
    int part[NUM_BINS];
    int running = 0;
    for (int i = 0; i < binCount; i++) {
        running += bins[first + i];
        part[i] = running;
    }

    // Offset = sum of the totals of all previous processes
    int offset = 0;
    IP_EVENT(0, "exscan")
    MPI_Exscan(&running, &offset, 1, MPI_INT, MPI_SUM, comm);
    if (rank == 0) offset = 0; // MPI leaves it undefined on rank 0

    // Apply the offset, normalize and share the mapping
    IP_OFFSET(0, offset)
    IP_EVENT(0, "normalize")
    unsigned char mappedPart[NUM_BINS];
    for (int i = 0; i < binCount; i++)
        mappedPart[i] = (unsigned char)(255LL * (part[i] + offset) / numPixels);
    unsigned char mapping[NUM_BINS];
    IP_EVENT(0, "allgather")
    MPI_Allgatherv(mappedPart, binCount, MPI_UNSIGNED_CHAR, mapping,
                   binCounts, binDispls, MPI_UNSIGNED_CHAR, comm);

    // Remap the local pixels and collect them
    IP_EVENT(0, "remap")
    for (int i = 0; i < n; i++)
        local[i] = mapping[local[i]];
    IP_EVENT(0, "gather")
    MPI_Gatherv(local, n, MPI_UNSIGNED_CHAR,
                output, counts, displs, MPI_UNSIGNED_CHAR, 0, comm);
    IP_EVENT(0, "done")
}
