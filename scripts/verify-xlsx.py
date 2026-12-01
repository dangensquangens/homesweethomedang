"""Check My Little Home's XLSX archive and workbook structure.

Usage: python scripts/verify-xlsx.py FILE [--control]
Install openpyxl in the checking environment. The browser exporter has no dependencies.
"""
import argparse
import posixpath
from collections import Counter
from xml.etree import ElementTree as ET
from zipfile import ZipFile

from openpyxl import load_workbook


def verify(filename, control):
    with ZipFile(filename) as archive:
        assert archive.testzip() is None, "A ZIP component did not pass its CRC check"
        entries = archive.namelist()
        assert len(entries) == len(set(entries)), "Duplicate ZIP paths"
        documents = {name: ET.fromstring(archive.read(name)) for name in entries}
        for path, relationships in documents.items():
            if not path.endswith(".rels"):
                continue
            parent = posixpath.dirname(posixpath.dirname(path))
            for relationship in relationships:
                if relationship.get("TargetMode") == "External":
                    continue
                target = relationship.attrib["Target"]
                resolved = (target.lstrip("/") if target.startswith("/") else
                            posixpath.normpath(posixpath.join(parent, target)))
                assert resolved in documents, (path, target, resolved)
        content_types = documents["[Content_Types].xml"]
        for item in content_types:
            if "PartName" in item.attrib:
                assert item.attrib["PartName"].lstrip("/") in documents
        chart_files = [path for path in entries if path.startswith("xl/charts/chart")]
        assert len(chart_files) == 7

    book = load_workbook(filename)
    values = load_workbook(filename, data_only=True)
    assert len(book.worksheets) == 18
    assert [sheet.title[:2] for sheet in book.worksheets] == [f"{i:02}" for i in range(1, 19)]
    dashboard, settings, summary, plan = book.worksheets[:4]
    assert len(dashboard._charts) == 7
    assert plan.freeze_panes == "D4"
    assert plan.tables["BuyPlan"].autoFilter
    assert plan.tables["BuyPlan"].tableColumns[13].calculatedColumnFormula
    assert len(plan.data_validations.dataValidation) >= 5
    assert len(summary.conditional_formatting) >= 2
    assert "₽" in settings["B6"].number_format
    assert settings["B4"].is_date
    assert book.worksheets[14]["C5"].hyperlink
    chart_sheet = book.worksheets[15]
    for chart in dashboard._charts:
        for series in chart.series:
            for source in (series.cat.strRef, series.val.numRef):
                sheet_name, address = source.f.rsplit("!", maxsplit=1)
                assert sheet_name.strip("'") == chart_sheet.title
                data = chart_sheet[address.replace("$", "")]
                assert len(data) >= 1
                assert all(cell.data_type != "e" for row in data for cell in row)
    formula_cells = Counter(cell.data_type for sheet in book.worksheets for row in sheet for cell in row)
    assert formula_cells["f"] > 1000
    assert not [cell.coordinate for sheet in values.worksheets for row in sheet for cell in row if cell.data_type == "e"]
    if control:
        assert values.worksheets[0]["A5"].value == 332388.50
        reconciliation = values.worksheets[8]
        assert any(row[13].value == "control" and [cell.value for cell in row[15:20]] ==
                   [6000, 5500, 6000, -500, 500] for row in reconciliation.iter_rows(min_row=4, max_col=21))
    else:
        assert values.worksheets[0]["A5"].value == 326388.50
        assert values.worksheets[11]["B5"].value == 504933
    print(f"Verified {len(book.worksheets)} sheets, {len(chart_files)} native charts, "
          f"{formula_cells['f']} formulas, ZIP checksums, and linked OOXML parts.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("workbook")
    parser.add_argument("--control", action="store_true", help="Check the 2,000 x 3 fixture")
    args = parser.parse_args()
    verify(args.workbook, args.control)
