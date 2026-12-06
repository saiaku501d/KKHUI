import test from "node:test";
import assert from "node:assert/strict";
import standards from "../src/data/warning-standards.json" with {type:"json"};
import {duplicatesSyncedLanguage, warningClaimSchemaFor, warningStandardSchema} from "../scripts/warning-claims-core.mjs";

const base = {
  id: "86c9eca1-088f-4e89-9de2-1202a7ed6bed", kind: "game", subjectId: "game-001",
  summary: "Тестове твердження", description: "Тестове пояснення",
  sourceUrl: "https://example.com/source", observedOn: "2025-03-01",
  reason: "ru_localization", assessment: "warning", origin: "automatic", status: "pending",
};
const review = by => ({by, at: "2025-03-01T12:00:00.000Z", note: ""});
const schema = warningClaimSchemaFor(standards);
const valid = claim => schema.safeParse(claim).success;

test("автоматичне підтвердження обмежено перевіреними фактами про мови, регіон і відгуки куратора", () => {
  assert.equal(valid({...base,status:"confirmed",review:review("verified_fact")}),true);
  assert.equal(valid({...base,reason:"ru_region_available",status:"confirmed",review:review("verified_fact")}),true);
  for (const [reason,assessment] of [["curator_positive","positive"],["curator_neutral","neutral"],["curator_negative","warning"]])
    assert.equal(valid({...base,reason,assessment,status:"confirmed",review:review("verified_fact")}),true);
  // The type of a curator statement is fixed by the review it comes from.
  assert.equal(valid({...base,reason:"curator_neutral",assessment:"warning"}),false);
  for (const reason of ["ru_social_language","ru_social_platform"]) {
    assert.equal(valid({...base,reason}),true);
    assert.equal(valid({...base,reason,status:"confirmed",review:review("verified_fact")}),false);
    assert.equal(valid({...base,reason,status:"confirmed",review:review("editor")}),true);
  }
  assert.equal(valid({...base,origin:"manual",status:"confirmed",review:review("verified_fact")}),false);
  assert.equal(valid({...base,status:"rejected",review:review("verified_fact")}),false);
});

test("стандартні й власні твердження мають окремі джерела балів", () => {
  const standard = {id:"new-criterion", label:"Назва", description:"Опис", assessment:"warning", points:3};
  assert.equal(warningStandardSchema.safeParse(standard).success,true);
  assert.equal(warningStandardSchema.safeParse({...standard,id:"ru_localization",assessment:"positive"}).success,false);
  assert.equal(valid({...base,reason:standard.id}),false);
  assert.equal(warningClaimSchemaFor([...standards,standard]).safeParse({...base,reason:standard.id}).success,true);
  assert.equal(valid({...base,points:3}),false);
  assert.equal(valid({...base,reason:"other",points:3}),true);
  assert.equal(valid({...base,reason:"other",points:-1}),false);
});

test("твердження перевіряє джерело, оцінку, тип запису і статус рішення", () => {
  assert.equal(valid({...base,sourceUrl:"https://user@example.com/source"}),false);
  assert.equal(valid({...base,sourceUrl:"https://gamesite/source"}),false);
  assert.equal(valid({...base,observedOn:"2025-02-30"}),false);
  assert.equal(valid({...base,reason:"uk_localization",assessment:"warning"}),false);
  assert.equal(valid({...base,reason:"uk_localization",assessment:"positive"}),true);
  assert.equal(valid({...base,kind:"developer"}),false);
  assert.equal(valid({...base,status:"confirmed"}),false);
  assert.equal(valid({...base,review:review("editor")}),false);
});

test("позначка «без доказів» доступна лише редакторським твердженням", () => {
  const manual = {...base,reason:"curator_negative",origin:"manual",status:"confirmed",review:review("editor"),unproven:true};
  assert.equal(valid(manual),true);
  assert.equal(valid({...manual,unproven:false}),false);
  assert.equal(valid({...base,status:"confirmed",review:review("verified_fact"),unproven:true}),false);
});

test("ручне твердження про мову не може посилатися на сторінку Steam тієї ж гри", () => {
  const game = {id:"game-001",steam:{appId:"123"}};
  const claim = {...base,reason:"uk_localization",assessment:"positive",origin:"manual",status:"confirmed",
    sourceUrl:"https://store.steampowered.com/app/123/Game_Name/"};
  assert.equal(duplicatesSyncedLanguage(claim,game),true);
  assert.equal(duplicatesSyncedLanguage({...claim,status:"rejected"},game),false);
  assert.equal(duplicatesSyncedLanguage({...claim,sourceUrl:"https://store.steampowered.com/app/999/"},game),false);
  assert.equal(duplicatesSyncedLanguage({...claim,sourceUrl:"https://creator.itch.io/game"},game),false);
  assert.equal(duplicatesSyncedLanguage({...claim,origin:"automatic"},game),false);
  assert.equal(duplicatesSyncedLanguage({...claim,reason:"curator_negative"},game),false);
  assert.equal(duplicatesSyncedLanguage(claim,{id:"game-001",steam:{appId:null}}),false);
});

test("нейтральне твердження не дає балів", () => {
  const standard = {id:"info", label:"Назва", description:"Опис", assessment:"neutral", points:0};
  assert.equal(warningStandardSchema.safeParse(standard).success,true);
  assert.equal(warningStandardSchema.safeParse({...standard,points:1}).success,false);
  assert.equal(valid({...base,reason:"other",assessment:"neutral",points:2}),false);
  assert.equal(valid({...base,reason:"other",assessment:"neutral",points:0}),true);
});
