package com.yuzhua.security;

import com.yuzhua.domain.enums.AdminRole;

import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

@Target({ElementType.METHOD, ElementType.TYPE})
@Retention(RetentionPolicy.RUNTIME)
public @interface RequireRole {

    AdminRole[] value();

    boolean allowClinicAdmin() default true;
}
