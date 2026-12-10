package com.yuzhua.fixturea;

import com.yuzhua.fixtureb.CycleB;

public record CycleA(CycleB dependency) {
}
