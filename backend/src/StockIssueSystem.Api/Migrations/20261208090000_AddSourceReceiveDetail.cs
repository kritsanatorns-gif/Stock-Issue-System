using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using StockIssueSystem.Api.Data;

#nullable disable
namespace StockIssueSystem.Api.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("20261208090000_AddSourceReceiveDetail")]
public partial class AddSourceReceiveDetail : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("""
            IF COL_LENGTH(N'dbo.StockHeader', N'SourceReceiveNo') IS NULL
                ALTER TABLE dbo.StockHeader ADD SourceReceiveNo nvarchar(30) NOT NULL
                    CONSTRAINT DF_StockHeader_SourceReceiveNo DEFAULT N'';
            IF COL_LENGTH(N'dbo.StockDetail', N'SourceReceiveDetailId') IS NULL
                ALTER TABLE dbo.StockDetail ADD SourceReceiveDetailId int NULL
                    CONSTRAINT FK_StockDetail_SourceReceive REFERENCES dbo.StockDetail(DetailId);
            """);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropColumn(name: "SourceReceiveNo", schema: "dbo", table: "StockHeader");
        migrationBuilder.DropForeignKey(name: "FK_StockDetail_SourceReceive", schema: "dbo", table: "StockDetail");
        migrationBuilder.DropColumn(name: "SourceReceiveDetailId", schema: "dbo", table: "StockDetail");
    }
}
