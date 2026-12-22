"use client";

import { useId, useRef } from "react";
import { Ruler, X } from "lucide-react";

export function RingSizeGuide({ supportHref }: { supportHref: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  return (
    <div>
      <button type="button" aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}
        className="inline-flex min-h-11 items-center gap-2 text-sm font-medium text-[#735328] underline underline-offset-4">
        <Ruler size={17} aria-hidden /> Yüzük ölçümü nasıl öğrenebilirim?
      </button>
      <dialog ref={dialog} aria-labelledby={title}
        className="fixed inset-0 m-auto max-h-[85dvh] w-[calc(100%-2rem)] max-w-lg overflow-y-auto overscroll-contain rounded-3xl bg-[#fffdf9] p-0 text-stone-800 shadow-xl backdrop:bg-black/50">
        <header className="sticky top-0 flex items-center justify-between gap-2 border-b border-stone-200 bg-[#fffdf9] py-2 pl-5 pr-2">
          <h2 id={title} className="font-serif text-xl">Yüzük ölçü rehberi</h2>
          <button type="button" aria-label="Rehberi kapat" className="grid size-11 place-items-center rounded-full hover:bg-stone-100"
            onClick={() => dialog.current?.close()}><X size={19} aria-hidden /></button>
        </header>
        <div className="space-y-5 p-5 text-sm leading-relaxed">
          <p>İki yöntemden birini seç. Çizimler ölçüm yönünü gösterir. Ölçüm için milimetreli bir cetvel kullan.</p>
          <section className="flex items-center gap-4">
            <svg aria-hidden="true" viewBox="0 0 100 100" className="w-1/4 max-w-24 shrink-0">
              <circle cx="50" cy="50" r="40" fill="none" stroke="#ceb58d" strokeWidth="8"/>
              <path d="M14 50H86 M22 45L14 50L22 55 M78 45L86 50L78 55" stroke="#423123" strokeWidth="2" fill="none"/>
            </svg>
            <div><h3 className="font-semibold">Yüzüğün varsa · İç çap</h3>
              <p>Aynı parmağına rahat oturan bir yüzüğü düz zemine koy. Tam merkezden, bir iç kenardan diğerine ölç. Metal kalınlığını dahil etme.</p>
            </div>
          </section>
          <section className="flex items-center gap-4">
            <svg aria-hidden="true" viewBox="0 0 100 100" className="w-1/4 max-w-24 shrink-0">
              <path d="M28 94V28a22 22 0 0 1 44 0V94" fill="#f1e1cd" stroke="#957045" strokeWidth="2"/>
              <path d="M24 54Q50 65 76 54V70Q50 81 24 70Z" fill="#fff" stroke="#70512c" strokeWidth="2"/>
              <path d="M51 60L89 50V66L51 76Z" fill="#e8d0aa" stroke="#70512c" strokeWidth="2"/>
              <path d="M51 56V80" stroke="#943b39" strokeWidth="3"/>
            </svg>
            <div><h3 className="font-semibold">Yüzüğün yoksa · Parmak çevresi</h3>
              <p>İnce bir kâğıt şeridi parmağının tabanına sıkmadan sar. Uçların birleştiği yeri işaretle. Şeridi açıp başlangıçtan işarete kadar ölç.</p>
            </div>
          </section>
          <table className="w-full text-center tabular-nums [&_td]:py-2 [&_th]:p-2">
            <caption className="pb-2 text-left font-semibold">Yaklaşık ABD ölçüleri</caption>
            <thead className="bg-[#f3eadc]"><tr><th scope="col">Numara</th><th scope="col">İç çap</th><th scope="col">İç çevre</th></tr></thead>
            <tbody className="divide-y divide-stone-200">
              <tr><th scope="row">10</th><td>19,8 mm</td><td>62,1 mm</td></tr>
              <tr><th scope="row">11</th><td>20,6 mm</td><td>64,6 mm</td></tr>
            </tbody>
          </table>
          <p>Tablo genel referans içindir. Bu modelin gerçek ölçüleri üretici kalıbına göre değişebilir.</p>
          <div className="rounded-2xl bg-[#f6f0e7] p-4">
            <h3 className="font-semibold">İki numara arasında mı kaldın?</h3>
            <p>Ölçümü tekrarla ve yüzüğün ekleminden rahatça geçeceğini kontrol et. Emin değilsen ölçünü milimetre olarak bize yaz.</p>
            <a href={supportHref} target="_blank" rel="noopener noreferrer"
              className="mt-3 flex min-h-11 items-center justify-center rounded-full bg-[#173c33] px-3 text-center font-medium text-white">
              WhatsApp’tan ölçü sor
            </a>
          </div>
        </div>
      </dialog>
    </div>
  );
}
