package com.yuzhua.fixtureb;

import com.yuzhua.fixturea.CycleA;

public record CycleB(CycleA dependency) {
}
