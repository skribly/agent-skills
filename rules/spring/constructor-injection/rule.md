---
id: spring/constructor-injection
title: "Inject required dependencies through the constructor, not with @Autowired on fields."
severity: medium
versions: "3.0+"
applies: "*.java, *.kt"
review-only: "`@Autowired` sits on the line above the field, and on a constructor it is fine."
skill: framework-guide
source: "Spring Framework reference: dependency injection"
url: https://docs.spring.io/spring-framework/reference/core/beans/dependencies/factory-collaborators.html
since: 0.3.0
---

## Why

The Spring reference recommends constructors for mandatory dependencies: the bean cannot exist half-built, the fields can be final, and a test can create it with `new` and no container. Field injection hides the dependencies and needs reflection to test.

## Fix

Make the fields `private final` and take them in the one constructor (no `@Autowired` needed with a single constructor); keep setter injection for optional dependencies.

## Examples

```java
// bad
@Service
class OrderService {
    @Autowired
    private OrderRepository orders;
}
// good
@Service
class OrderService {
    private final OrderRepository orders;

    OrderService(OrderRepository orders) {
        this.orders = orders;
    }
}
```
