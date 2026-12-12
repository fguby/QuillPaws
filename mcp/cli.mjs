import { exampleLibrary } from "../src/libraryFormat.js";
import {
  check,
  deliver,
  DeliveryError,
  doctor,
  readInput,
  receipt,
} from "./deliver.mjs";

async function run([command, file, option, ticket, ...extra]) {
  if (command === "example" && file === undefined) return exampleLibrary;
  if (command === "doctor" && file === undefined) return doctor();
  if (command === "check" && file && option === undefined)
    return receipt(check(await readInput(file)).info);
  if (
    command === "send" &&
    file &&
    option === "--ticket" &&
    ticket &&
    !extra.length
  )
    return deliver(await readInput(file), ticket);
  throw new DeliveryError(
    "用法 / Usage · check FILE | send FILE --ticket TOKEN | example | doctor · FILE=- 读取标准输入 / read stdin",
  );
}

run(process.argv.slice(2))
  .then((result) => console.log(JSON.stringify(result)))
  .catch((error) => {
    const reason =
      error instanceof DeliveryError
        ? error.message
        : "操作失败，请检查资料包。 Check the library package.";
    console.error(JSON.stringify({ error: reason }));
    process.exitCode = 1;
  });
