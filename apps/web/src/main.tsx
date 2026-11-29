import "@/trusted-types";
import { render } from "@solidjs/web";

import { Root } from "@/router";

import "@/styles/index.css";

const element = document.getElementById("root");
if (element) {
  render(() => <Root />, element);
}
