// WELLNESS_COMPANY_ISOLATION_V126C_FINAL
import { NextRequest, NextResponse } from "next/server";
import { getParticipantFromPortalSession } from "@/lib/wellness/portalAuth";
import { createClient } from "@supabase/supabase-js";
import { postSupportWebhook } from "@/lib/wellness/supportServer";
import { buildCoachGroupUnitMap, matchingCoachAssignment } from "@/lib/wellness/coachGroupAccess";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// WELLNESS_PARTICIPANT_CHAT_UNREAD_SUMMARY_V74
// WELLNESS_PARTICIPANT_ASSIGNED_COACH_PROFILE_V76

// WELLNESS_PARTICIPANT_COACH_CHAT_API_V54
// Reuses wellness_coach_notes and wellness_coach_note_reads. No schema changes.

function adminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SERVICE_KEY ||
    process.env.SUPABASE_SERVICE_ROLE;

  if (!url || !key) {
    throw new Error("Supabase admin env is missing.");
  }

  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function asNumber(value: unknown) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function clean(value: unknown) {
  return String(value || "").trim();
}

function notePriority(note: any) {
  const status = clean(note.follow_up_status).toLowerCase();
  if (status.includes("medical")) return "high";
  if (status.includes("progress")) return "medium";
  if (status.includes("open")) return "medium";
  return "normal";
}

function isChatNote(note: any) {
  const topic = clean(note?.topic).toLowerCase();
  const issue = clean(note?.main_issue).toLowerCase();
  const status = clean(note?.follow_up_status).toLowerCase();
  return (
    topic.includes("chat") || issue.startsWith("chat:") || status === "chat"
  );
}

function chatSender(note: any) {
  const issue = clean(note?.main_issue).toLowerCase();
  const topic = clean(note?.topic).toLowerCase();
  return issue.includes("participant") || topic.includes("peserta")
    ? "participant"
    : "coach";
}

function participantGroupIds(row: any) {
  return [
    row?.wellness_group_unit_id,
    row?.wellness_kelompok_id,
    row?.group_unit_id,
    row?.group_id,
    row?.wellness_group_id,
  ]
    .map(clean)
    .filter(Boolean);
}

async function matchingAssignment(
  supabase: any,
  participant: any,
  assignments: any[],
) {
  const ids = participantGroupIds(participant);
  const companyId = asNumber(participant?.wellness_company_id || participant?.company_id);
  // For a participant with a known company, only group units inside that
  // company are eligible. Prevent legacy group_id collisions across entities.
  let units = buildCoachGroupUnitMap([]);
  if (companyId > 0 && (assignments || []).some((item: any) =>
    ids.includes(clean(item?.wellness_group_unit_id)) ||
    asNumber(item?.onboarding_company_id) === companyId)) {
    const { data, error } = await supabase.from("wellness_group_units")
      .select("id,company_id,parent_id").eq("company_id", companyId);
    if (error) throw error;
    units = buildCoachGroupUnitMap(data || []);
  }

  return (assignments || []).find((item: any) => {
    const id = clean(item?.wellness_group_unit_id);
    const scope = clean(item?.onboarding_company_id);
    if (scope) return Boolean(matchingCoachAssignment(participant, [item], units));
    if (!id || !ids.includes(id)) return false;
    // Preserve legacy unscoped matching only for genuinely unscoped participants.
    return companyId > 0 ? units.has(id) : true;
  }) || null;
}

function participantGroupName(row: any) {
  return (
    clean(
      row?.group_unit_name ||
        row?.group_name ||
        row?.risk_group ||
        row?.risk_category ||
        row?.category,
    ) || "-"
  );
}

async function assignedCoachProfile(supabase: any, participantId: number) {
  const { data: participant } = await supabase
    .from("wellness_participants")
    .select("*")
    .eq("id", participantId)
    .maybeSingle();
  if (!participant) return null;

  const { data: assignments } = await supabase
    .from("wellness_coach_group_assignments")
    .select("*")
    .eq("is_active", true)
    .limit(1000);
  const assignment = await matchingAssignment(supabase, participant, assignments || []);
  if (!assignment?.coach_user_id) return null;

  const { data: coach } = await supabase
    .from("wellness_coach_users")
    .select("*")
    .eq("id", assignment.coach_user_id)
    .maybeSingle();
  if (!coach) return null;

  const profileResult = await postSupportWebhook("wellnessProfileGet", {
    actorType: "coach",
    actorId: String(coach.id),
  }).catch(() => ({ profile: null }));
  const profile = profileResult?.profile || {};

  return {
    id: coach.id,
    name:
      clean(profile.name || coach.name || coach.full_name || coach.email) ||
      "Coach Wellness",
    email: clean(coach.email),
    photo_url: clean(profile.photo_url),
    photo_preview_url: clean(profile.photo_preview_url),
    group_name:
      clean(assignment.group_name) || participantGroupName(participant),
  };
}

async function readMapForNotes(
  supabase: any,
  participantId: number,
  noteIds: number[],
) {
  if (noteIds.length === 0) return new Map<number, string>();

  const { data, error } = await supabase
    .from("wellness_coach_note_reads")
    .select("note_id, read_at")
    .eq("participant_id", participantId)
    .in("note_id", noteIds);

  if (error) return new Map<number, string>();
  return new Map(
    (data || []).map((item: any) => [Number(item.note_id), item.read_at]),
  );
}

export async function GET(request: NextRequest) {
  try {
    const supabase = adminClient();
    const participantId = asNumber(
      request.nextUrl.searchParams.get("participant_id"),
    );
    const mode = clean(request.nextUrl.searchParams.get("mode")).toLowerCase();
    const chatMode = mode === "chat" || mode === "chat_summary";

    if (!participantId) {
      return NextResponse.json(
        { ok: false, message: "participant_id wajib diisi." },
        { status: 400 },
      );
    }
    // Existing target/notes reader must not expose self-targets to other participants.
    const sessionParticipant = await getParticipantFromPortalSession(supabase, request);
    if (!sessionParticipant?.id || Number(sessionParticipant.is_active)===0)
      return NextResponse.json({ok:false,message:"Session peserta belum aktif."},{status:401});
    if (Number(sessionParticipant.id)!==participantId)
      return NextResponse.json({ok:false,message:"Akses peserta tidak sesuai."},{status:403});

    const { data: allNotes, error: notesError } = await supabase
      .from("wellness_coach_notes")
      .select("*")
      .eq("participant_id", participantId)
      .order("created_at", { ascending: true })
      .limit(chatMode ? 100 : 50);

    if (notesError) {
      return NextResponse.json(
        { ok: false, message: notesError.message },
        { status: 500 },
      );
    }

    const selectedNotes = (allNotes || []).filter((note: any) =>
      chatMode ? isChatNote(note) : !isChatNote(note),
    );
    const noteIds = selectedNotes
      .map((note: any) => Number(note.id))
      .filter(Boolean);
    const readMap = await readMapForNotes(supabase, participantId, noteIds);

    if (chatMode) {
      const coach = await assignedCoachProfile(supabase, participantId);
      const messages = selectedNotes.map((note: any) => {
        const readAt = readMap.get(Number(note.id)) || null;
        return {
          ...note,
          sender: chatSender(note),
          message: clean(note.coach_note || note.action_plan),
          is_read: Boolean(readAt),
          read_at: readAt,
        };
      });

      const unreadCoachMessages = messages.filter(
        (item: any) => item.sender === "coach" && !item.is_read,
      ).length;

      if (mode === "chat_summary") {
        return NextResponse.json({
          ok: true,
          participant_id: participantId,
          unread_count: unreadCoachMessages,
          unread_coach_messages: unreadCoachMessages,
          coach,
        });
      }

      return NextResponse.json({
        ok: true,
        participant_id: participantId,
        messages,
        unread_coach_messages: messages.filter(
          (item: any) => item.sender === "coach" && !item.is_read,
        ).length,
        coach,
      });
    }

    const result = selectedNotes
      .slice()
      .sort((a: any, b: any) =>
        clean(b?.created_at || b?.session_date).localeCompare(
          clean(a?.created_at || a?.session_date),
        ),
      )
      .slice(0, 20)
      .map((note: any) => {
        const readAt = readMap.get(Number(note.id)) || null;
        return {
          ...note,
          is_read: Boolean(readAt),
          read_at: readAt,
          priority: notePriority(note),
        };
      });

    return NextResponse.json({
      ok: true,
      participant_id: participantId,
      unread_count: result.filter((note: any) => !note.is_read).length,
      high_priority_unread: result.filter(
        (note: any) => !note.is_read && note.priority === "high",
      ).length,
      notes: result,
    });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, message: error?.message || "Gagal memuat catatan coach." },
      { status: 500 },
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const supabase = adminClient();
    const body = await request.json().catch(() => ({}));
    const action = clean(body.action).toLowerCase();
    const participantId = asNumber(body.participant_id);

    if (!participantId) {
      return NextResponse.json(
        { ok: false, message: "participant_id wajib diisi." },
        { status: 400 },
      );
    }
    // Existing target/notes reader must not expose self-targets to other participants.
    const sessionParticipant = await getParticipantFromPortalSession(supabase, request);
    if (!sessionParticipant?.id || Number(sessionParticipant.is_active)===0)
      return NextResponse.json({ok:false,message:"Session peserta belum aktif."},{status:401});
    if (Number(sessionParticipant.id)!==participantId)
      return NextResponse.json({ok:false,message:"Akses peserta tidak sesuai."},{status:403});

    if (action === "send_chat") {
      const message = clean(body.message);
      if (!message) {
        return NextResponse.json(
          { ok: false, message: "Pesan chat wajib diisi." },
          { status: 400 },
        );
      }

      const { data: participant, error: participantError } = await supabase
        .from("wellness_participants")
        .select("*")
        .eq("id", participantId)
        .maybeSingle();

      if (participantError || !participant) {
        return NextResponse.json(
          { ok: false, message: "Peserta tidak ditemukan." },
          { status: 404 },
        );
      }

      const { data: assignments, error: assignmentError } = await supabase
        .from("wellness_coach_group_assignments")
        .select("*")
        .eq("is_active", true)
        .limit(1000);

      if (assignmentError) {
        return NextResponse.json(
          { ok: false, message: assignmentError.message },
          { status: 500 },
        );
      }

      const assignment = await matchingAssignment(supabase, participant, assignments || []);
      if (!assignment?.coach_user_id) {
        return NextResponse.json(
          {
            ok: false,
            message: "Coach untuk kelompok peserta belum di-assign.",
          },
          { status: 400 },
        );
      }

      const now = new Date().toISOString();
      const payload = {
        coach_user_id: assignment.coach_user_id,
        participant_id: participantId,
        wellness_group_unit_id:
          assignment.wellness_group_unit_id ||
          participant.wellness_group_unit_id ||
          participant.group_unit_id ||
          null,
        group_name:
          clean(assignment.group_name) || participantGroupName(participant),
        session_date: now.slice(0, 10),
        topic: "Chat Peserta",
        main_issue: "chat:participant",
        coach_note: message,
        action_plan: "",
        follow_up_status: "Open",
        next_follow_up_date: null,
        updated_at: now,
      };

      const { data, error } = await supabase
        .from("wellness_coach_notes")
        .insert(payload)
        .select("*")
        .single();

      if (error) {
        return NextResponse.json(
          { ok: false, message: error.message },
          { status: 500 },
        );
      }

      return NextResponse.json({
        ok: true,
        message: "Pesan sudah dikirim kepada coach.",
        chat: data,
      });
    }

    if (action === "mark_chat_read") {
      const noteIds = (
        Array.isArray(body.note_ids) ? body.note_ids : [body.note_id]
      )
        .map(asNumber)
        .filter(Boolean);

      if (noteIds.length === 0) {
        return NextResponse.json(
          { ok: false, message: "note_id chat wajib diisi." },
          { status: 400 },
        );
      }

      const { data: notes, error: notesError } = await supabase
        .from("wellness_coach_notes")
        .select("*")
        .eq("participant_id", participantId)
        .in("id", noteIds);

      if (notesError) throw notesError;

      const allowedIds = (notes || [])
        .filter((note: any) => isChatNote(note) && chatSender(note) === "coach")
        .map((note: any) => Number(note.id));

      const payload = allowedIds.map((noteId: number) => ({
        note_id: noteId,
        participant_id: participantId,
        read_at: new Date().toISOString(),
      }));

      if (payload.length > 0) {
        const { error } = await supabase
          .from("wellness_coach_note_reads")
          .upsert(payload, { onConflict: "note_id,participant_id" });
        if (error) throw error;
      }

      return NextResponse.json({
        ok: true,
        message: "Chat sudah ditandai dibaca.",
      });
    }

    const noteId = asNumber(body.note_id);
    const markAll = Boolean(body.mark_all);

    if (!markAll && !noteId) {
      return NextResponse.json(
        { ok: false, message: "note_id wajib diisi." },
        { status: 400 },
      );
    }

    let payload: Array<{
      note_id: number;
      participant_id: number;
      read_at: string;
    }> = [];

    if (markAll) {
      const { data: notes, error: notesError } = await supabase
        .from("wellness_coach_notes")
        .select("*")
        .eq("participant_id", participantId)
        .order("created_at", { ascending: false })
        .limit(50);

      if (notesError) throw notesError;

      payload = (notes || [])
        .filter((note: any) => !isChatNote(note))
        .map((note: any) => ({
          note_id: Number(note.id),
          participant_id: participantId,
          read_at: new Date().toISOString(),
        }));
    } else {
      payload = [
        {
          note_id: noteId,
          participant_id: participantId,
          read_at: new Date().toISOString(),
        },
      ];
    }

    if (payload.length > 0) {
      const { error } = await supabase
        .from("wellness_coach_note_reads")
        .upsert(payload, { onConflict: "note_id,participant_id" });
      if (error) throw error;
    }

    return NextResponse.json({
      ok: true,
      message: markAll
        ? "Semua catatan coach sudah ditandai dibaca."
        : "Catatan coach sudah ditandai dibaca.",
    });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, message: error?.message || "Gagal memproses catatan." },
      { status: 500 },
    );
  }
}
