---
id: spring/security-filter-chain
title: "Configure Spring Security with a SecurityFilterChain bean, not by extending WebSecurityConfigurerAdapter."
severity: high
versions: "3.0+"
applies: "*.java, *.kt"
check: '\bextends\s+WebSecurityConfigurerAdapter\b'
skill: framework-guide
source: "Spring Security reference: Configuration Migrations"
url: https://docs.enterprise.spring.io/spring-security/reference/5.8/migration/servlet/config.html
since: 0.3.0
---

## Why

Spring Security 5.4 added the `SecurityFilterChain` bean as the replacement for extending WebSecurityConfigurerAdapter, and 6.0, which Spring Boot 3.0 uses, removes the adapter together with `configure(WebSecurity)`, `configure(AuthenticationManagerBuilder)`, `antMatchers` and `mvcMatchers`; code that uses them does not compile.

## Fix

Declare a `@Bean SecurityFilterChain filterChain(HttpSecurity http)` that builds `http` and returns `http.build()`; replace `configure(WebSecurity)` with a `WebSecurityCustomizer` bean, `configure(AuthenticationManagerBuilder)` with a `UserDetailsService` or `AuthenticationManager` bean, and `antMatchers` or `mvcMatchers` with `requestMatchers` inside `authorizeHttpRequests`.

## Examples

```java
// bad
public class SecurityConfig extends WebSecurityConfigurerAdapter {
    @Override
    protected void configure(HttpSecurity http) throws Exception {
        http.authorizeRequests().anyRequest().authenticated().and().httpBasic();
    }
}
// good
@Bean
SecurityFilterChain filterChain(HttpSecurity http) throws Exception {
    http.authorizeHttpRequests(auth -> auth.anyRequest().authenticated())
        .httpBasic(Customizer.withDefaults());
    return http.build();
}
```
