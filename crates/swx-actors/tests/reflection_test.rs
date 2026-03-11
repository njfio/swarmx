use swx_actors::evolve::ReflectionAgent;

#[test]
fn reflection_agent_exists() {
    let _: fn() -> &'static str = || std::any::type_name::<ReflectionAgent>();
}
