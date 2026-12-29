import { render } from "preact";
import { App } from "./app";
import { start } from "./state";
import "./style.css";

render(<App />, document.getElementById("app")!);
void start();
if (import.meta.env.PROD && "serviceWorker" in navigator) void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`);
