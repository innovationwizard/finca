import { AnalyzeDocumentCommand, TextractClient, type Block } from "@aws-sdk/client-textract";
import { cropToCard } from "./crop-card";
import {
  DPI_QUERIES,
  fieldsFromLayout,
  fieldsFromQueries,
  lowConfidenceFields,
  readIdentityLines,
  type DocumentKind,
  type FieldConfidence,
  type PlacedLine,
  type QueryAnswer,
  type ReadFields,
} from "./read-document";

export type ExtractedIdentity = ReadFields & {
  confidence: FieldConfidence;
  lowConfidence: (keyof ReadFields)[];
  read: boolean;
  cropped: Buffer;
};

function queryAnswers(blocks: Block[]): QueryAnswer[] {
  const byId = new Map(blocks.map((block) => [block.Id, block]));
  const answers: QueryAnswer[] = [];
  for (const block of blocks) {
    if (block.BlockType !== "QUERY" || !block.Query?.Alias) continue;
    const answerId = block.Relationships?.find((relation) => relation.Type === "ANSWER")?.Ids?.[0];
    const answer = answerId ? byId.get(answerId) : undefined;
    if (!answer?.Text) continue;
    answers.push({
      alias: block.Query.Alias,
      text: answer.Text,
      confidence: answer.Confidence ?? null,
    });
  }
  return answers;
}

export async function extractIdentity(bytes: Buffer, kind: DocumentKind): Promise<ExtractedIdentity> {
  const cropped = await cropToCard(bytes);
  const client = new TextractClient({ region: process.env.AWS_REGION || "us-west-2" });
  const result = await client.send(
    new AnalyzeDocumentCommand({
      Document: { Bytes: cropped },
      FeatureTypes: ["FORMS", "QUERIES"],
      QueriesConfig: { Queries: DPI_QUERIES.map((query) => ({ ...query })) },
    }),
  );
  const blocks = result.Blocks ?? [];
  const lineText = blocks
    .filter((block) => block.BlockType === "LINE" && block.Text)
    .map((block) => block.Text as string);
  const placed: PlacedLine[] = blocks
    .filter((block) => block.BlockType === "LINE" && block.Text)
    .map((block) => ({
      text: block.Text as string,
      confidence: block.Confidence ?? null,
      top: block.Geometry?.BoundingBox?.Top ?? 0,
      left: block.Geometry?.BoundingBox?.Left ?? 0,
    }));
  const fromLayout = fieldsFromLayout(placed);
  const fromQueries = fieldsFromQueries(queryAnswers(blocks));
  const fromLines = readIdentityLines(lineText, kind);
  // The lines under each printed label keep accents and the full CUI. Query answers on a DPI often drop both.
  const fields: ReadFields = {
    nombres: fromLayout.fields.nombres ?? fromQueries.fields.nombres ?? fromLines.nombres,
    apellidos: fromLayout.fields.apellidos ?? fromQueries.fields.apellidos ?? fromLines.apellidos,
    cui: fromLayout.fields.cui ?? fromQueries.fields.cui ?? fromLines.cui,
    birthDate: fromLayout.fields.birthDate ?? fromQueries.fields.birthDate ?? fromLines.birthDate,
  };
  const confidence: FieldConfidence = {
    nombres: confidenceFor("nombres", fromLayout, fromQueries, fields),
    apellidos: confidenceFor("apellidos", fromLayout, fromQueries, fields),
    cui: confidenceFor("cui", fromLayout, fromQueries, fields),
    birthDate: confidenceFor("birthDate", fromLayout, fromQueries, fields),
  };
  return {
    ...fields,
    confidence,
    lowConfidence: lowConfidenceFields(confidence, fields),
    read: Boolean(fields.nombres || fields.apellidos || fields.cui || fields.birthDate),
    cropped,
  };
}

function confidenceFor(
  key: keyof ReadFields,
  fromLayout: { fields: ReadFields; confidence: FieldConfidence },
  fromQueries: { fields: ReadFields; confidence: FieldConfidence },
  fields: ReadFields,
): number | null {
  if (!fields[key]) return null;
  if (fromLayout.fields[key]) return roundScore(fromLayout.confidence[key]);
  if (fromQueries.fields[key]) return roundScore(fromQueries.confidence[key]);
  return null;
}

function roundScore(score: number | null): number | null {
  return score == null ? null : Math.round(score);
}
