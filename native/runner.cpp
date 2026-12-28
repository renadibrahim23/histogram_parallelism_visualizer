#include <algorithm>
#include <chrono>
#include <cstdio>
#include <fstream>
#include <iomanip>
#include <iostream>
#include <sstream>
#include <stdexcept>
#include <string>
#include <vector>
#include "image_io.h"
#include "../omp/kernel.hpp"
#include "../mpi/kernel.hpp"

using namespace std;
using Clock = chrono::steady_clock;
using Bytes = vector<unsigned char>;

#ifdef IP_OBSERVE
static string describe(const capture::Worker& w) {
    ostringstream s;
    s << setprecision(10) << "{\"offset\":" << w.offset;
    auto spans = [&](const char* name, const capture::ranges& v) {
        s << ",\"" << name << "\":[";
        bool comma = false;
        for(auto r : v) {
            if(comma) s << ',';
            s << '[' << r.first << ',' << r.second << ']';
            comma = true;
        }
        s << ']';
    };
    spans("pixels",w.pixels);
    spans("bins",w.bins);
    spans("mapped",w.mapped);
    s << ",\"us\":{";
    bool comma = false;
    for(auto event : w.events) {
        if(comma) s << ',';
        s << '"' << event.first << "\":" << event.second;
        comma = true;
    }
    s << "}}";
    return s.str();
}
#endif

// Input decoding and format conversion are deliberately outside the kernel.
static int process(char** argv, int rank, int world) {
    const string kind = argv[1];
    const bool mpi = kind == "mpi", omp = kind == "omp";
    const int workers = stoi(argv[4]), repeats = stoi(argv[5]), warmup = stoi(argv[6]);
    if((!mpi && !omp && kind != "seq") || workers < 1 || workers > 64 ||
       (mpi && world != workers) || (!mpi && !omp && workers != 1) ||
       repeats < 0 || repeats > 1000 || warmup < 0 || warmup > 100)
        throw invalid_argument("Invalid configuration");
    io::Image input, output;
    int dims[2] = {};
    if(rank == 0) {
        input = io::load_gray(argv[2]);
        if(!input.pixels() || input.pixels() > 16777216)
            throw runtime_error("Input must contain 1 to 16777216 pixels");
        dims[0] = input.width;
        dims[1] = input.height;
        output = {dims[0],dims[1], Bytes(input.pixels())};
    }
    if(mpi) MPI_Bcast(dims,2,MPI_INT,0,MPI_COMM_WORLD);
    const int n = dims[0]*dims[1];
    int actual = world;
    vector<int> wide, result, counts(world), starts(world), bins(world), first(world);
    Bytes local;
    if(omp) {
        wide.assign(input.gray.begin(),input.gray.end());
        result.resize(n);
        omp_set_dynamic(0);
        omp_set_num_threads(workers);
        // Separate team probe. The trace also verifies the real kernel team.
#pragma omp parallel
        {
#pragma omp single
            actual = omp_get_num_threads();
        }
        if(actual != workers) throw runtime_error("OpenMP team size mismatch");
    }
    if(mpi) {
        split(n,world,counts.data(),starts.data());
        split(256,world,bins.data(),first.data());
        local.resize(counts[rank]);
    }
    auto execute = [&]() {
        if(mpi) {
            histogramEqualizationMPI(input.gray.data(),n,output.gray.data(),local.data(),
                counts.data(),starts.data(),bins.data(),first.data(),MPI_COMM_WORLD);
        } else if(omp) {
            histogram_equalization_omp(wide.data(),n,result.data());
        } else {
            IP_EVENT(0, "count")
            auto h = histeq::build_histogram(input.gray.data(),n);
            IP_EVENT(0, "prefix")
            auto lut = histeq::build_lut(h,n,255);
            IP_EVENT(0, "remap")
            histeq::apply_lut(input.gray.data(),output.gray.data(),n,lut);
            IP_EVENT(0, "done")
        }
    };
    vector<double> samples;
    string trace;
#ifdef IP_OBSERVE
    capture::workers.resize(omp ? workers : 1);
    for(auto& w : capture::workers) w.events.reserve(16);
    if(!omp) {
        auto& w = capture::workers.front();
        int start = mpi ? starts[rank] : 0, lo = mpi ? first[rank] : 0;
        w.pixels = w.mapped = {{start, start + (mpi ? counts[rank] : n)}};
        w.bins = {{lo,lo + (mpi ? bins[rank] : 256)}};
    }
    if(mpi) MPI_Barrier(MPI_COMM_WORLD);
    capture::origin = Clock::now();
    execute();
    if(mpi) {
        // Collect serialized, rank-local intervals after the kernel returns.
        string row = describe(capture::workers.front());
        int len = static_cast<int>(row.size());
        MPI_Gather(&len,1,MPI_INT,counts.data(),1,MPI_INT,0,MPI_COMM_WORLD);
        int total = 0;
        if(!rank) for(int i=0;i<world;i++) { starts[i]=total; total+=counts[i]; }
        vector<char> all(total);
        MPI_Gatherv(row.data(),len,MPI_CHAR,all.data(),counts.data(),starts.data(),
                     MPI_CHAR,0,MPI_COMM_WORLD);
        if(!rank) for(int i=0;i<world;i++) {
            if(i) trace += ',';
            trace.append(all.data()+starts[i],counts[i]);
        }
    } else {
        for(auto& w : capture::workers) {
            if(w.team != workers) throw runtime_error("Kernel team size mismatch");
            if(!trace.empty()) trace += ',';
            trace += describe(w);
        }
    }
#else
    if(!repeats) execute();
    else {
        for(int i=0; i<warmup; ++i) execute();
        for(int i=0; i<repeats; ++i) {
            if(mpi) MPI_Barrier(MPI_COMM_WORLD);
            auto begin = Clock::now();
            execute();
            double ms = chrono::duration<double,milli>(Clock::now()-begin).count();
            double maximum = ms;
            if(mpi) MPI_Reduce(&ms,&maximum,1,MPI_DOUBLE,MPI_MAX,0,MPI_COMM_WORLD);
            if(!rank) samples.push_back(maximum);
        }
    }
#endif
    if(rank) return 0;
    if(omp) copy(result.begin(),result.end(),output.gray.begin());
    io::save_gray(argv[3],output);
    ofstream json(argv[7]);
    json << setprecision(10) << "{\"kind\":\"" << kind << "\",\"workers\":" << workers
         << ",\"actual\":" << actual << ",\"compiler\":\"" << IP_COMPILER
         << "\",\"build\":\"" << IP_BUILD << "\",\"flags\":" << quoted(IP_FLAGS)
         << ",\"width\":" << dims[0] << ",\"height\":" << dims[1] << ",\"samples\":[";
    for(size_t i=0;i<samples.size();i++) json << (i ? "," : "") << samples[i];
    json << "],\"lanes\":[" << trace << "]}\n";
    return json ? 0 : 1;
}

int main(int argc,char** argv) {
    if(argc!=8) {
        cerr << "Usage: ip_run|ip_trace|ip_profile seq|omp|mpi in.png out.pgm workers repeats warmup result.json\n";
        return 1;
    }
    const bool mpi = string(argv[1])=="mpi";
    int rank=0,world=1;
    if(mpi) {
        MPI_Init(&argc,&argv);
        MPI_Comm_rank(MPI_COMM_WORLD,&rank);
        MPI_Comm_size(MPI_COMM_WORLD,&world);
    }
    int rc=1;
    try { rc=process(argv,rank,world); }
    catch(const exception& e) {
        cerr << e.what() << endl;
        if(mpi) MPI_Abort(MPI_COMM_WORLD,1);
        return 1;
    }
    if(mpi) MPI_Finalize();
    return rc;
}
